import { statSync } from "node:fs";
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectConfig } from "./config.js";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const transcriptJsonName = "transcricao.json";
const transcriptSrtName = "transcricao.srt";
const maxCommandOutput = 64 * 1024;

function isWithin(parent: string, candidate: string): boolean {
  const pathFromParent = relative(parent, candidate);
  return (
    pathFromParent === "" ||
    (pathFromParent !== ".." &&
      !pathFromParent.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromParent))
  );
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "erro inesperado.";
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function appendOutput(current: string, chunk: string): string {
  return `${current}${chunk}`.slice(-maxCommandOutput);
}

function runCommand(command: string, args: string[], label: string): Promise<string> {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout = appendOutput(stdout, chunk);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = appendOutput(stderr, chunk);
    });

    child.once("error", (error) => {
      rejectCommand(new Error(`${label}: não foi possível iniciar o processo: ${error.message}`));
    });
    child.once("close", (code, signal) => {
      if (code === 0) {
        resolveCommand(stdout);
        return;
      }

      const detail = stderr.trim() || stdout.trim() || "sem detalhes adicionais.";
      const exitDetail = signal ? `sinal ${signal}` : `código ${String(code)}`;
      rejectCommand(new Error(`${label} falhou (${exitDetail}): ${detail}`));
    });
  });
}

function findPython(): string {
  const venvPython =
    process.platform === "win32"
      ? resolve(projectRoot, ".venv", "Scripts", "python.exe")
      : resolve(projectRoot, ".venv", "bin", "python");
  const candidates = [
    ...(exists(venvPython) ? [venvPython] : []),
    ...(process.platform === "win32" ? ["python"] : ["python3", "python"]),
  ];

  for (const command of candidates) {
    const result = spawnSync(command, ["-c", "import faster_whisper"], {
      cwd: projectRoot,
      encoding: "utf8",
      windowsHide: true,
    });
    if (!result.error && result.status === 0) {
      return command;
    }
  }

  throw new Error(
    "faster-whisper não está disponível no Python encontrado. Execute `npm run doctor` para diagnosticar o ambiente.",
  );
}

function exists(path: string): boolean {
  try {
    statSync(path);
    return true;
  } catch {
    return false;
  }
}

function resolveFfprobePath(ffmpegPath: string): string {
  const fileName = `ffprobe${extname(ffmpegPath)}`;
  const folder = dirname(ffmpegPath);
  return folder === "." ? fileName : join(folder, fileName);
}

async function ensureProjectDirectory(root: string, configuredPath: string, label: string) {
  const target = resolve(root, configuredPath);
  if (target === root || !isWithin(root, target)) {
    throw new Error(`O caminho de ${label} deve permanecer dentro da pasta do projeto.`);
  }

  await mkdir(target, { recursive: true });
  const realTarget = await realpath(target);
  if (!isWithin(root, realTarget)) {
    throw new Error(`O caminho real de ${label} sai da pasta do projeto.`);
  }
  return realTarget;
}

async function validateInput(root: string, configuredPath: string): Promise<string> {
  const rawFolder = resolve(root, "Bruto");
  const inputPath = resolve(root, configuredPath);
  if (inputPath === rawFolder || !isWithin(rawFolder, inputPath)) {
    throw new Error("O vídeo bruto deve estar dentro da pasta Bruto/.");
  }

  let realRawFolder: string;
  let realInputPath: string;
  try {
    [realRawFolder, realInputPath] = await Promise.all([
      realpath(rawFolder),
      realpath(inputPath),
    ]);
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new Error(`Vídeo bruto não encontrado: ${relative(root, inputPath)}.`);
    }
    throw error;
  }

  if (!isWithin(root, realRawFolder) || !isWithin(realRawFolder, realInputPath)) {
    throw new Error("O caminho real do vídeo bruto deve permanecer dentro de Bruto/.");
  }

  const inputStat = await stat(realInputPath);
  if (!inputStat.isFile()) {
    throw new Error("O caminho do vídeo bruto não aponta para um arquivo regular.");
  }

  return realInputPath;
}

async function ensureOutputDoesNotExist(path: string): Promise<void> {
  try {
    await lstat(path);
    throw new Error(
      `O arquivo de saída já existe: ${relative(projectRoot, path)}. Mova-o ou remova-o antes de gerar uma nova transcrição.`,
    );
  } catch (error) {
    if (isMissingFileError(error)) {
      return;
    }
    throw error;
  }
}

async function main(): Promise<void> {
  let workDirectory: string | undefined;
  let publishedJsonPath: string | undefined;

  try {
    const config = await loadProjectConfig(projectRoot);
    const root = resolve(config.diretorioRaiz);
    if (root !== projectRoot) {
      throw new Error("diretorioRaiz deve corresponder à pasta deste projeto.");
    }

    const realRoot = await realpath(projectRoot);
    const inputPath = await validateInput(realRoot, config.entrada.videoBruto);
    const transcriptDirectory = await ensureProjectDirectory(
      realRoot,
      config.diretorios.transcricoes,
      "Transcrições",
    );
    const temporaryDirectory = await ensureProjectDirectory(
      realRoot,
      config.diretorios.temporarios,
      "Temporários",
    );
    const jsonOutputPath = join(transcriptDirectory, transcriptJsonName);
    const srtOutputPath = join(transcriptDirectory, transcriptSrtName);
    await Promise.all([
      ensureOutputDoesNotExist(jsonOutputPath),
      ensureOutputDoesNotExist(srtOutputPath),
    ]);

    const ffprobePath = resolveFfprobePath(config.ffmpegPath);
    const audioStreams = await runCommand(
      ffprobePath,
      [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=codec_type",
        "-of",
        "csv=p=0",
        inputPath,
      ],
      "FFprobe",
    );
    if (audioStreams.trim() === "") {
      throw new Error("O vídeo bruto não contém uma faixa de áudio para transcrever.");
    }

    workDirectory = await mkdtemp(join(temporaryDirectory, "transcricao-"));
    const audioPath = join(workDirectory, "audio.wav");
    const stagedJsonPath = join(workDirectory, transcriptJsonName);
    const stagedSrtPath = join(workDirectory, transcriptSrtName);

    console.log(`Extraindo áudio de ${relative(realRoot, inputPath)}...`);
    await runCommand(
      config.ffmpegPath,
      [
        "-nostdin",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        inputPath,
        "-map",
        "0:a:0",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-c:a",
        "pcm_s16le",
        "-f",
        "wav",
        audioPath,
      ],
      "Extração de áudio",
    );

    console.log(`Transcrevendo com faster-whisper (${config.modeloWhisper}, ${config.whisperDevice})...`);
    await runCommand(
      findPython(),
      [
        join(realRoot, "scripts", "transcribe.py"),
        "--audio",
        audioPath,
        "--source-name",
        relative(realRoot, inputPath),
        "--model",
        config.modeloWhisper,
        "--device",
        config.whisperDevice,
        "--json",
        stagedJsonPath,
        "--srt",
        stagedSrtPath,
      ],
      "Transcrição faster-whisper",
    );

    const transcriptContents = await readFile(stagedJsonPath, "utf8");
    const transcript: unknown = JSON.parse(transcriptContents);
    if (
      typeof transcript !== "object" ||
      transcript === null ||
      !("segments" in transcript) ||
      !Array.isArray(transcript.segments)
    ) {
      throw new Error("O arquivo JSON gerado não contém a lista esperada de segmentos.");
    }
    await Promise.all([
      stat(stagedSrtPath),
      ensureOutputDoesNotExist(jsonOutputPath),
      ensureOutputDoesNotExist(srtOutputPath),
    ]);

    await rename(stagedJsonPath, jsonOutputPath);
    publishedJsonPath = jsonOutputPath;
    try {
      await rename(stagedSrtPath, srtOutputPath);
    } catch (error) {
      await rm(jsonOutputPath);
      publishedJsonPath = undefined;
      throw error;
    }

    console.log(`Transcrição JSON: ${relative(realRoot, jsonOutputPath)}`);
    console.log(`Legendas SRT: ${relative(realRoot, srtOutputPath)}`);
    if (transcript.segments.length === 0) {
      console.warn("Nenhuma fala foi detectada; os arquivos foram gerados sem segmentos.");
    } else {
      console.log(`Segmentos transcritos: ${transcript.segments.length}.`);
    }
    publishedJsonPath = undefined;
  } catch (error) {
    console.error(`Falha na etapa de transcrição: ${errorMessage(error)}`);
    process.exitCode = 1;
  } finally {
    if (workDirectory) {
      try {
        await rm(workDirectory, { recursive: true });
      } catch (error) {
        console.error(`Não foi possível limpar ${workDirectory}: ${errorMessage(error)}`);
        process.exitCode = 1;
      }
    }
    if (publishedJsonPath && process.exitCode !== 0) {
      try {
        await rm(publishedJsonPath);
      } catch (error) {
        console.error(`Não foi possível remover a saída parcial: ${errorMessage(error)}`);
      }
    }
  }
}

void main();
