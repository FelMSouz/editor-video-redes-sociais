import { accessSync, constants, existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { loadProjectConfig } from "./config.js";

type CheckLevel = "OK" | "AVISO" | "PENDENTE" | "ERRO";

interface CommandResult {
  ok: boolean;
  output: string;
  error?: string;
}

interface PythonEnvironment {
  command: string;
  hasFasterWhisper: boolean;
  avVersion: string | null;
}

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let blockers = 0;

function report(level: CheckLevel, label: string, detail: string, blocking = false): void {
  console.log(`[${level}] ${label}: ${detail}`);
  if (blocking) {
    blockers += 1;
  }
}

function run(command: string, args: string[]): CommandResult {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    encoding: "utf8",
    timeout: 30_000,
    windowsHide: true,
  });

  if (result.error) {
    return { ok: false, output: "", error: result.error.message };
  }
  return {
    ok: result.status === 0,
    output: `${result.stdout ?? ""}\n${result.stderr ?? ""}`,
  };
}

function isWithin(parent: string, candidate: string): boolean {
  const pathFromParent = relative(parent, candidate);
  return (
    pathFromParent === "" ||
    (pathFromParent !== ".." &&
      !pathFromParent.startsWith(`..${sep}`) &&
      !isAbsolute(pathFromParent))
  );
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function checkConfiguredDirectory(label: string, root: string, configuredPath: string): void {
  const target = resolve(root, configuredPath);
  if (!isWithin(root, target)) {
    report("ERRO", label, "o caminho configurado sai da pasta raiz do projeto.", true);
    return;
  }

  if (existsSync(target) && !isDirectory(target)) {
    report("ERRO", label, "o caminho existe, mas não é uma pasta.", true);
    return;
  }

  if (existsSync(target)) {
    const realRoot = realpathSync(root);
    const realTarget = realpathSync(target);
    if (!isWithin(realRoot, realTarget)) {
      report("ERRO", label, "o caminho real sai da pasta raiz do projeto.", true);
      return;
    }
  }

  report(
    existsSync(target) ? "OK" : "AVISO",
    label,
    existsSync(target) ? "caminho válido." : "a pasta ainda não existe; será criada pelo pipeline.",
  );
}

function findPython(): PythonEnvironment | null {
  const venvPython =
    process.platform === "win32"
      ? resolve(projectRoot, ".venv", "Scripts", "python.exe")
      : resolve(projectRoot, ".venv", "bin", "python");
  const candidates = [
    ...(existsSync(venvPython) ? [venvPython] : []),
    ...(process.platform === "win32" ? ["python"] : ["python3", "python"]),
  ];

  for (const command of candidates) {
    if (!run(command, ["--version"]).ok) {
      continue;
    }
    const importCheck = run(command, ["-c", "import faster_whisper"]);
    const avCheck = run(command, ["-c", "import av; print(av.__version__)"]);
    return {
      command,
      hasFasterWhisper: importCheck.ok,
      avVersion: avCheck.ok ? avCheck.output.trim() : null,
    };
  }
  return null;
}

function resolveFfprobePath(ffmpegPath: string): string {
  const fileName = `ffprobe${extname(ffmpegPath)}`;
  const folder = dirname(ffmpegPath);
  return folder === "." ? fileName : join(folder, fileName);
}

function findBrowserBinary(directory: string, binaryName: string, depth = 0): string | null {
  if (depth > 4 || !existsSync(directory)) {
    return null;
  }

  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = join(directory, entry.name);
    if (entry.isFile() && entry.name === binaryName) {
      return entryPath;
    }
    if (entry.isDirectory()) {
      const nested = findBrowserBinary(entryPath, binaryName, depth + 1);
      if (nested) {
        return nested;
      }
    }
  }
  return null;
}

async function main(): Promise<void> {
  console.log("Diagnóstico do ambiente do projeto\n");

  let config;
  try {
    config = await loadProjectConfig(projectRoot);
  } catch (error) {
    const detail = error instanceof Error ? error.message : "erro inesperado ao carregar a configuração.";
    report("ERRO", "Configuração", detail, true);
    finish();
    return;
  }
  report("OK", "Configuração", "JSON carregado e valores validados.");

  const root = resolve(config.diretorioRaiz);
  if (root !== projectRoot) {
    report("ERRO", "Diretório raiz", "deve corresponder à pasta deste projeto.", true);
    finish();
    return;
  }
  if (!isDirectory(root)) {
    report("ERRO", "Diretório raiz", "a pasta configurada não existe.", true);
    finish();
    return;
  }
  report("OK", "Diretório raiz", "corresponde à pasta do projeto.");

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  if (nodeMajor >= 20) {
    report("OK", "Node.js", `versão ${process.versions.node}.`);
  } else {
    report("ERRO", "Node.js", "é necessária a versão 20 ou superior.", true);
  }

  const ffmpeg = run(config.ffmpegPath, ["-hide_banner", "-encoders"]);
  if (!ffmpeg.ok) {
    report(
      "ERRO",
      "FFmpeg",
      ffmpeg.error ?? "não foi possível executar ou listar os encoders.",
      true,
    );
  } else {
    const hasH264 = /\blibx264\b/.test(ffmpeg.output);
    const hasAac = /\baac\b/.test(ffmpeg.output);
    if (hasH264 && hasAac) {
      report("OK", "FFmpeg", "executável e com encoders libx264 e AAC.");
    } else {
      report("ERRO", "FFmpeg", "é necessário suporte a libx264 e AAC.", true);
    }
  }

  const ffprobePath = resolveFfprobePath(config.ffmpegPath);
  const ffprobe = run(ffprobePath, ["-version"]);
  if (ffprobe.ok) {
    report("OK", "FFprobe", "executável.");
  } else {
    report("ERRO", "FFprobe", ffprobe.error ?? "não foi possível executar.", true);
  }

  const python = findPython();
  if (!python) {
    report("ERRO", "Python", "Python 3 não foi encontrado.", true);
  } else if (python.hasFasterWhisper) {
    report("OK", "faster-whisper", `disponível no interpretador ${python.command}.`);
  } else {
    report(
      "PENDENTE",
      "faster-whisper",
      `não está instalado no interpretador ${python.command}.`,
      true,
    );
  }
  if (!python || !python.avVersion) {
    report("PENDENTE", "PyAV", "não foi possível detectar uma versão instalada.", true);
  } else {
    const avMajorVersion = Number(python.avVersion.split(".")[0]);
    if (Number.isInteger(avMajorVersion) && avMajorVersion >= 11 && avMajorVersion < 19) {
      report("OK", "PyAV", `versão ${python.avVersion}, compatível com faster-whisper 1.2.1.`);
    } else {
      report(
        "ERRO",
        "PyAV",
        `versão ${python.avVersion} incompatível com faster-whisper 1.2.1; use PyAV >=11 e <19.`,
        true,
      );
    }
  }

  const remotionInstalled =
    existsSync(resolve(projectRoot, "node_modules/remotion/package.json")) &&
    existsSync(resolve(projectRoot, "node_modules/@remotion/cli/package.json"));
  if (remotionInstalled) {
    report("OK", "Remotion", "pacotes principais encontrados.");
  } else {
    report(
      "PENDENTE",
      "Remotion",
      "não está configurado; confirmar versão e licença antes da instalação.",
      true,
    );
  }

  const browserName =
    process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell";
  const browserPath = findBrowserBinary(
    resolve(projectRoot, "node_modules/.remotion/chrome-headless-shell"),
    browserName,
  );
  if (!browserPath) {
    report("PENDENTE", "Chromium do Remotion", "execute `npx remotion browser ensure`.", true);
  } else if (!isWithin(realpathSync(root), realpathSync(browserPath))) {
    report("ERRO", "Chromium do Remotion", "o navegador está fora da pasta do projeto.", true);
  } else {
    try {
      if (process.platform !== "win32") {
        accessSync(browserPath, constants.X_OK);
      }
      report("OK", "Chromium do Remotion", "Headless Shell encontrado dentro de node_modules.");
    } catch {
      report("ERRO", "Chromium do Remotion", "o binário não tem permissão de execução.", true);
    }
  }

  const rawFolder = resolve(root, "Bruto");
  const rawFile = resolve(root, config.entrada.videoBruto);
  if (!isWithin(root, rawFolder) || !isWithin(rawFolder, rawFile) || rawFile === rawFolder) {
    report("ERRO", "Vídeo bruto", "o caminho deve apontar para um arquivo dentro de Bruto/.", true);
  } else if (
    existsSync(rawFolder) &&
    !isWithin(realpathSync(root), realpathSync(rawFolder))
  ) {
    report("ERRO", "Pasta Bruto", "o caminho real sai da pasta raiz do projeto.", true);
  } else if (!existsSync(rawFile)) {
    report(
      "AVISO",
      "Vídeo bruto",
      `não encontrado (${relative(root, rawFile)}); adicione-o antes do teste de edição.`,
    );
  } else {
    let rawPath = rawFile;
    let realRawFolder = rawFolder;
    try {
      rawPath = realpathSync(rawFile);
      realRawFolder = realpathSync(rawFolder);
    } catch {
      report("ERRO", "Vídeo bruto", "não foi possível resolver o caminho real do arquivo.", true);
      finish();
      return;
    }
    if (
      !isWithin(realpathSync(root), realRawFolder) ||
      !isWithin(realRawFolder, rawPath) ||
      !statSync(rawFile).isFile()
    ) {
      report("ERRO", "Vídeo bruto", "deve ser um arquivo regular dentro de Bruto/.", true);
    } else {
      report("OK", "Vídeo bruto", `${relative(root, rawFile)} encontrado.`);
    }
  }

  checkConfiguredDirectory("Referências", root, config.diretorios.referencias);
  checkConfiguredDirectory("Transcrições", root, config.diretorios.transcricoes);
  checkConfiguredDirectory("Temporários", root, config.diretorios.temporarios);
  checkConfiguredDirectory("Saída", root, config.diretorios.saida);

  const finalPath = resolve(root, config.diretorios.saida, config.diretorios.arquivoFinal);
  if (!isWithin(root, finalPath)) {
    report("ERRO", "Arquivo final", "o caminho configurado sai da pasta raiz do projeto.", true);
  } else if (existsSync(finalPath) && !isWithin(realpathSync(root), realpathSync(finalPath))) {
    report("ERRO", "Arquivo final", "o caminho real sai da pasta raiz do projeto.", true);
  } else if (existsSync(finalPath) && !statSync(finalPath).isFile()) {
    report("ERRO", "Arquivo final", "o caminho existe, mas não é um arquivo.", true);
  } else {
    report("OK", "Arquivo final", `${relative(root, finalPath)} ficará dentro do projeto.`);
  }

  finish();
}

function finish(): void {
  console.log();
  if (blockers > 0) {
    console.log(`Diagnóstico concluído com ${blockers} pendência(s) bloqueante(s).`);
    process.exitCode = 1;
  } else {
    console.log("Diagnóstico concluído; ambiente pronto para o próximo passo.");
  }
}

main().catch((error: unknown) => {
  const detail = error instanceof Error ? error.message : "erro inesperado.";
  console.error(`Falha inesperada no diagnóstico: ${detail}`);
  process.exitCode = 1;
});
