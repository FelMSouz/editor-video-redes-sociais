import { constants } from "node:fs";
import {
  access,
  lstat,
  link,
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { spawn, spawnSync } from "node:child_process";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loadProjectConfig } from "./config.js";

interface TranscriptWord {
  start: number;
  end: number;
  text: string;
}

interface Caption {
  start: number;
  end: number;
  text: string;
}

interface ProcessOutput {
  stdout: string;
  stderr: string;
}

interface ProbeStream {
  codec_type?: unknown;
  width?: unknown;
  height?: unknown;
  r_frame_rate?: unknown;
}

interface ProbeResult {
  streams?: unknown;
  format?: {
    duration?: unknown;
  };
}

interface LoudnessMeasurement {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const maxCommandOutput = 128 * 1024;
const truePeakLimit = -1.5;
const loudnessTolerance = 1.5;

function isWithin(parent: string, candidate: string): boolean {
  const pathFromParent = relative(parent, candidate);
  return (
    pathFromParent === "" ||
    (pathFromParent !== ".." &&
      !pathFromParent.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromParent))
  );
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "erro inesperado.";
}

function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

function appendOutput(current: string, chunk: string): string {
  return `${current}${chunk}`.slice(-maxCommandOutput);
}

function runCommand(
  command: string,
  args: string[],
  label: string,
  showRenderProgress = false,
): Promise<ProcessOutput> {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let pendingProgress = "";

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout = appendOutput(stdout, chunk);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr = appendOutput(stderr, chunk);
      if (showRenderProgress) {
        pendingProgress += chunk.replace(/\u001b\[[0-9;]*m/g, "");
        const lines = pendingProgress.split(/[\r\n]+/);
        pendingProgress = lines.pop() ?? "";
        for (const line of lines) {
          if (/Rendered \d+\/\d+|Encoded \d+\/\d+/.test(line)) {
            console.log(line.trim());
          }
        }
      }
    });

    child.once("error", (error) => {
      rejectCommand(new Error(`${label}: não foi possível iniciar o processo: ${error.message}`));
    });
    child.once("close", (code, signal) => {
      if (showRenderProgress && /Rendered \d+\/\d+|Encoded \d+\/\d+/.test(pendingProgress)) {
        console.log(pendingProgress.trim());
      }
      if (code === 0) {
        resolveCommand({ stdout, stderr });
        return;
      }

      const detail = stderr.trim() || stdout.trim() || "sem detalhes adicionais.";
      const exitDetail = signal ? `sinal ${signal}` : `código ${String(code)}`;
      rejectCommand(new Error(`${label} falhou (${exitDetail}): ${detail}`));
    });
  });
}

function getProbeData(output: string, label: string): ProbeResult {
  try {
    return JSON.parse(output) as ProbeResult;
  } catch {
    throw new Error(`${label} retornou metadados inválidos.`);
  }
}

function finiteNumber(value: unknown, label: string): number {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) {
    throw new Error(`${label} não é um número válido.`);
  }
  return number;
}

function parseLoudnessMeasurement(output: string): LoudnessMeasurement {
  const jsonBlock = output.match(/\{\s*"input_i"[\s\S]*?\}/)?.[0];
  if (!jsonBlock) {
    throw new Error("O FFmpeg não retornou os dados da análise de loudness.");
  }

  let measurement: unknown;
  try {
    measurement = JSON.parse(jsonBlock);
  } catch {
    throw new Error("O FFmpeg retornou dados inválidos na análise de loudness.");
  }
  if (typeof measurement !== "object" || measurement === null) {
    throw new Error("A análise de loudness não retornou um objeto válido.");
  }

  const values = measurement as Record<string, unknown>;
  const fields = ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"] as const;
  const getValue = (field: (typeof fields)[number]): string => {
    const value = values[field];
    if (typeof value !== "string") {
      throw new Error(`A análise de loudness não retornou o campo '${field}'.`);
    }
    if (!Number.isFinite(Number(value))) {
      throw new Error(`A análise de loudness retornou um valor inválido em '${field}'.`);
    }
    return value;
  };

  return {
    input_i: getValue("input_i"),
    input_tp: getValue("input_tp"),
    input_lra: getValue("input_lra"),
    input_thresh: getValue("input_thresh"),
    target_offset: getValue("target_offset"),
  };
}

async function ensureProjectDirectory(
  root: string,
  configuredPath: string,
  label: string,
): Promise<string> {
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

async function resolveInput(root: string, configuredPath: string): Promise<string> {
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
  if (!(await stat(realInputPath)).isFile()) {
    throw new Error("O caminho do vídeo bruto não aponta para um arquivo regular.");
  }
  return realInputPath;
}

async function readTranscript(path: string, expectedSource: string): Promise<Caption[]> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (isMissingFileError(error)) {
      throw new Error(
        `Transcrição JSON não encontrada (${relative(projectRoot, path)}). Execute \`npm run transcribe\` primeiro.`,
      );
    }
    throw new Error(`Não foi possível ler a transcrição JSON: ${messageOf(error)}`);
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("sourceVideo" in parsed) ||
    typeof parsed.sourceVideo !== "string" ||
    !("segments" in parsed) ||
    !Array.isArray(parsed.segments)
  ) {
    throw new Error("A transcrição JSON não tem o formato esperado; gere-a novamente.");
  }
  if (parsed.sourceVideo !== expectedSource) {
    throw new Error(
      `A transcrição é de '${parsed.sourceVideo}', não do vídeo configurado. Execute \`npm run transcribe\` novamente.`,
    );
  }

  const words: TranscriptWord[] = [];
  for (const [segmentIndex, segment] of parsed.segments.entries()) {
    if (typeof segment !== "object" || segment === null) {
      throw new Error(`O segmento ${segmentIndex + 1} da transcrição não é válido.`);
    }
    if (!("words" in segment) || !Array.isArray(segment.words)) {
      throw new Error(
        `O segmento ${segmentIndex + 1} não contém timestamps por palavra. Execute \`npm run transcribe\` novamente.`,
      );
    }

    for (const [wordIndex, word] of segment.words.entries()) {
      if (
        typeof word !== "object" ||
        word === null ||
        !("start" in word) ||
        !("end" in word) ||
        !("text" in word) ||
        typeof word.text !== "string"
      ) {
        throw new Error(
          `A palavra ${wordIndex + 1} do segmento ${segmentIndex + 1} não é válida.`,
        );
      }

      const start = finiteNumber(word.start, `Início da palavra ${wordIndex + 1}`);
      const end = finiteNumber(word.end, `Fim da palavra ${wordIndex + 1}`);
      const text = word.text.trim();
      if (start < 0 || end <= start) {
        throw new Error(
          `A palavra ${wordIndex + 1} do segmento ${segmentIndex + 1} tem timestamps inválidos.`,
        );
      }
      if (!text) {
        continue;
      }
      words.push({ start, end, text });
    }
  }

  const captions: Caption[] = [];
  let lines = [""];
  let captionStart: number | undefined;
  let captionEnd: number | undefined;
  const publishCaption = (): void => {
    const text = lines.filter(Boolean).join("\n");
    if (text && captionStart !== undefined && captionEnd !== undefined) {
      captions.push({ start: captionStart, end: captionEnd, text });
    }
    lines = [""];
    captionStart = undefined;
    captionEnd = undefined;
  };

  for (const word of words) {
    if (captionEnd !== undefined && word.start - captionEnd > 0.8) {
      publishCaption();
    }

    const lastLineIndex = lines.length - 1;
    const lastLine = lines[lastLineIndex] ?? "";
    const candidate = lastLine ? `${lastLine} ${word.text}` : word.text;
    if (candidate.length <= 34 || !lastLine) {
      lines[lastLineIndex] = candidate;
    } else if (lines.length === 1) {
      lines.push(word.text);
    } else {
      publishCaption();
      lines[0] = word.text;
    }
    captionStart ??= word.start;
    captionEnd = word.end;
  }
  publishCaption();

  if (captions.length === 0) {
    throw new Error("A transcrição não contém timestamps por palavra para exibir legendas.");
  }
  return captions;
}

async function ensureOutputDoesNotExist(path: string): Promise<void> {
  try {
    await lstat(path);
    throw new Error(
      `O vídeo final já existe: ${relative(projectRoot, path)}. Mova-o ou remova-o antes de renderizar novamente.`,
    );
  } catch (error) {
    if (isMissingFileError(error)) {
      return;
    }
    throw error;
  }
}

async function getInputMetadata(ffprobePath: string, inputPath: string) {
  const probeOutput = await runCommand(
    ffprobePath,
    ["-v", "error", "-show_entries", "format=duration:stream=codec_type,width,height,r_frame_rate", "-of", "json", inputPath],
    "FFprobe",
  );
  const probe = getProbeData(probeOutput.stdout, "FFprobe");
  if (!Array.isArray(probe.streams)) {
    throw new Error("FFprobe não encontrou streams no vídeo bruto.");
  }
  const streams = probe.streams as ProbeStream[];
  if (!streams.some((stream) => stream.codec_type === "video")) {
    throw new Error("O arquivo configurado não contém uma faixa de vídeo.");
  }
  if (!streams.some((stream) => stream.codec_type === "audio")) {
    throw new Error("O vídeo bruto não contém áudio para renderizar.");
  }
  const duration = finiteNumber(probe.format?.duration, "Duração do vídeo");
  if (duration <= 0) {
    throw new Error("O vídeo bruto tem duração inválida.");
  }
  return { duration, streams };
}

async function analyzeLoudness(
  ffmpegPath: string,
  inputPath: string,
  targetLoudness: number,
  label: string,
): Promise<LoudnessMeasurement> {
  const result = await runCommand(
    ffmpegPath,
    [
      "-nostdin",
      "-hide_banner",
      "-nostats",
      "-loglevel",
      "info",
      "-i",
      inputPath,
      "-map",
      "0:a:0",
      "-vn",
      "-af",
      `loudnorm=I=${targetLoudness}:TP=${truePeakLimit}:LRA=11:print_format=json`,
      "-f",
      "null",
      "-",
    ],
    label,
  );
  return parseLoudnessMeasurement(result.stderr);
}

async function main(): Promise<void> {
  let workDirectory: string | undefined;
  let publishedOutputPath: string | undefined;
  let completed = false;

  try {
    const config = await loadProjectConfig(projectRoot);
    const root = resolve(config.diretorioRaiz);
    if (root !== projectRoot) {
      throw new Error("diretorioRaiz deve corresponder à pasta deste projeto.");
    }
    const realRoot = await realpath(projectRoot);
    const inputPath = await resolveInput(realRoot, config.entrada.videoBruto);
    const inputRelativePath = relative(realRoot, inputPath);
    const transcriptionDirectory = await ensureProjectDirectory(
      realRoot,
      config.diretorios.transcricoes,
      "Transcrições",
    );
    const temporaryDirectory = await ensureProjectDirectory(
      realRoot,
      config.diretorios.temporarios,
      "Temporários",
    );
    const outputDirectory = await ensureProjectDirectory(
      realRoot,
      config.diretorios.saida,
      "Saída",
    );
    const finalPath = resolve(outputDirectory, config.diretorios.arquivoFinal);
    if (
      finalPath === outputDirectory ||
      !isWithin(outputDirectory, finalPath) ||
      !isWithin(realRoot, finalPath) ||
      extname(finalPath).toLowerCase() !== ".mp4"
    ) {
      throw new Error("diretorios.arquivoFinal deve ser um arquivo MP4 dentro da pasta de saída.");
    }
    await ensureOutputDoesNotExist(finalPath);

    const transcriptPath = join(transcriptionDirectory, "transcricao.json");
    const segments = await readTranscript(transcriptPath, inputRelativePath);
    if (segments.length === 0) {
      throw new Error("A transcrição não contém segmentos; não há legendas para renderizar.");
    }

    const ffprobePath = resolveFfprobePath(config.ffmpegPath);
    const metadata = await getInputMetadata(ffprobePath, inputPath);
    const durationInFrames = Math.ceil(metadata.duration * config.formatacao.fps);
    const remotionBinary = resolve(
      realRoot,
      "node_modules",
      ".bin",
      process.platform === "win32" ? "remotion.cmd" : "remotion",
    );
    try {
      await access(remotionBinary, constants.X_OK);
    } catch (error) {
      throw new Error(`Remotion não está disponível para renderização: ${messageOf(error)}`);
    }

    workDirectory = await mkdtemp(join(temporaryDirectory, "render-"));
    const normalizedVideoPath = join(workDirectory, "video-normalizado.mp4");
    const propsPath = join(workDirectory, "props.json");
    const stagedOutputPath = join(workDirectory, "reel_final.mp4");
    const targetLoudness = config.formatacao.loudnessAlvoLufs;

    console.log(`Analisando áudio para normalização em ${targetLoudness} LUFS...`);
    const firstPass = await analyzeLoudness(
      config.ffmpegPath,
      inputPath,
      targetLoudness,
      "Análise de loudness",
    );
    const loudnessFilter = [
      `loudnorm=I=${targetLoudness}`,
      `TP=${truePeakLimit}`,
      "LRA=11",
      `measured_I=${firstPass.input_i}`,
      `measured_TP=${firstPass.input_tp}`,
      `measured_LRA=${firstPass.input_lra}`,
      `measured_thresh=${firstPass.input_thresh}`,
      `offset=${firstPass.target_offset}`,
      "linear=true",
      "print_format=summary",
    ].join(":");

    console.log("Gerando a mídia de trabalho com áudio normalizado...");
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
        "0:v:0",
        "-map",
        "0:a:0",
        "-map_metadata",
        "0",
        "-map_chapters",
        "0",
        "-c:v",
        "copy",
        "-af",
        loudnessFilter,
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movflags",
        "+faststart",
        normalizedVideoPath,
      ],
      "Normalização de áudio",
    );

    const normalizedRelativePath = relative(realRoot, normalizedVideoPath).split(sep).join("/");
    const props = {
      videoSrc: normalizedRelativePath,
      fontFamily: `${config.identidadeVisual.nomeDaFonte}, Arial, sans-serif`,
      captionStyle: {
        textColor: config.identidadeVisual.paletaCores.primaria,
        backgroundColor: config.identidadeVisual.paletaCores.fundo,
        backgroundOpacity: config.identidadeVisual.legendas.opacidadeFundo,
        fontSize: config.identidadeVisual.legendas.tamanhoFontePx,
        fontWeight: config.identidadeVisual.legendas.pesoFonte,
      },
      captions: segments,
    };
    await writeFile(propsPath, `${JSON.stringify(props)}\n`, { flag: "wx" });

    console.log(
      `Renderizando vídeo vertical (${config.formatacao.largura}×${config.formatacao.altura}, ${config.formatacao.fps} FPS)...`,
    );
    await runCommand(
      remotionBinary,
      [
        "render",
        join(realRoot, "src", "remotion", "index.tsx"),
        "MvpVideo",
        stagedOutputPath,
        "--props",
        propsPath,
        "--public-dir",
        realRoot,
        "--width",
        String(config.formatacao.largura),
        "--height",
        String(config.formatacao.altura),
        "--fps",
        String(config.formatacao.fps),
        "--duration",
        String(durationInFrames),
        "--codec",
        "h264",
        "--audio-codec",
        "aac",
        "--concurrency",
        "1",
        "--disallow-parallel-encoding",
      ],
      "Renderização Remotion",
      true,
    );

    const outputStat = await stat(stagedOutputPath);
    if (!outputStat.isFile() || outputStat.size === 0) {
      throw new Error("Remotion não gerou um vídeo final válido.");
    }

    const finalMetadata = await getInputMetadata(ffprobePath, stagedOutputPath);
    const finalStreams = finalMetadata.streams as ProbeStream[];
    const outputVideo = finalStreams.find((stream) => stream.codec_type === "video");
    if (
      Number(outputVideo?.width) !== config.formatacao.largura ||
      Number(outputVideo?.height) !== config.formatacao.altura ||
      outputVideo?.r_frame_rate !== `${config.formatacao.fps}/1`
    ) {
      throw new Error(
        `Vídeo renderizado fora do formato esperado: ${String(outputVideo?.width)}×${String(outputVideo?.height)} a ${String(outputVideo?.r_frame_rate)} FPS.`,
      );
    }

    const finalLoudness = await analyzeLoudness(
      config.ffmpegPath,
      stagedOutputPath,
      targetLoudness,
      "Validação de loudness final",
    );
    const measuredLoudness = finiteNumber(finalLoudness.input_i, "Loudness final");
    if (Math.abs(measuredLoudness - targetLoudness) > loudnessTolerance) {
      throw new Error(
        `Loudness final de ${measuredLoudness.toFixed(1)} LUFS fora da tolerância de ±${loudnessTolerance} LU do alvo ${targetLoudness} LUFS.`,
      );
    }

    await ensureOutputDoesNotExist(finalPath);
    await link(stagedOutputPath, finalPath);
    publishedOutputPath = finalPath;
    await unlink(stagedOutputPath);
    await rm(workDirectory, { recursive: true });
    workDirectory = undefined;
    completed = true;

    console.log(`Vídeo final: ${relative(realRoot, finalPath)}`);
    console.log(
      `Validação: ${config.formatacao.largura}×${config.formatacao.altura}, ${config.formatacao.fps} FPS, ${measuredLoudness.toFixed(1)} LUFS.`,
    );
  } catch (error) {
    console.error(`Falha na etapa de renderização: ${messageOf(error)}`);
    process.exitCode = 1;
  } finally {
    if (workDirectory) {
      try {
        await rm(workDirectory, { recursive: true });
      } catch (error) {
        console.error(`Não foi possível limpar ${workDirectory}: ${messageOf(error)}`);
        process.exitCode = 1;
      }
    }
    if (publishedOutputPath && !completed) {
      try {
        await unlink(publishedOutputPath);
      } catch (error) {
        console.error(`Não foi possível remover a saída parcial: ${messageOf(error)}`);
      }
    }
  }
}

function resolveFfprobePath(ffmpegPath: string): string {
  const fileName = `ffprobe${extname(ffmpegPath)}`;
  const folder = dirname(ffmpegPath);
  return folder === "." ? fileName : join(folder, fileName);
}

void main();
