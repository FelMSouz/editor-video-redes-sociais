import { readFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";

export interface ProjectConfig {
  diretorioRaiz: string;
  ffmpegPath: string;
  whisperDevice: "cpu" | "cuda";
  modeloWhisper: string;
  entrada: {
    urlReferencia: string | null;
    videoBruto: string;
  };
  identidadeVisual: {
    paletaCores: {
      primaria: string;
      destaque: string;
      fundo: string;
    };
    nomeDaFonte: string;
    legendas: {
      tamanhoFontePx: number;
      pesoFonte: number;
      opacidadeFundo: number;
    };
  };
  diretorios: {
    referencias: string;
    transcricoes: string;
    temporarios: string;
    saida: string;
    arquivoFinal: string;
  };
  formatacao: {
    largura: number;
    altura: number;
    fps: number;
    loudnessAlvoLufs: number;
  };
}

type JsonObject = Record<string, unknown>;

const ENV_KEYS = [
  "DIRETORIO_RAIZ",
  "FFMPEG_PATH",
  "WHISPER_DEVICE",
  "MODELO_WHISPER",
] as const;

function asObject(value: unknown, label: string): JsonObject {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`A configuração '${label}' deve ser um objeto.`);
  }
  return value as JsonObject;
}

function asString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`A configuração '${label}' deve ser um texto não vazio.`);
  }
  return value.trim();
}

function asPositiveNumber(value: unknown, label: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`A configuração '${label}' deve ser um número positivo.`);
  }
  return value;
}

function parseDotEnv(contents: string): Map<string, string> {
  const parsed = new Map<string, string>();

  for (const [index, rawLine] of contents.split(/\r?\n/).entries()) {
    const line = rawLine.trim();
    if (line === "" || line.startsWith("#")) {
      continue;
    }

    const match = /^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
    if (!match) {
      throw new Error(`Formato inválido no arquivo .env, linha ${index + 1}.`);
    }

    const key = match[1];
    const rawValue = match[2]?.trim() ?? "";
    if (!key || !ENV_KEYS.includes(key as (typeof ENV_KEYS)[number])) {
      continue;
    }

    const quote = rawValue[0];
    const isQuoted = quote === "\"" || quote === "'";
    if (isQuoted && rawValue.at(-1) !== quote) {
      throw new Error(`Valor entre aspas não fechado no arquivo .env, linha ${index + 1}.`);
    }

    const value = isQuoted
      ? rawValue.slice(1, -1)
      : (rawValue.split(/\s+#/, 1)[0] ?? "").trim();
    parsed.set(key, value);
  }

  return parsed;
}

async function loadDotEnv(projectRoot: string): Promise<Map<string, string>> {
  try {
    return parseDotEnv(await readFile(join(projectRoot, ".env"), "utf8"));
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") {
      return new Map();
    }
    throw error;
  }
}

function getOverride(
  key: (typeof ENV_KEYS)[number],
  dotEnv: Map<string, string>,
  fallback: string,
): string {
  const systemValue = process.env[key]?.trim();
  if (systemValue) {
    return systemValue;
  }
  const fileValue = dotEnv.get(key)?.trim();
  return fileValue || fallback;
}

function parseConfig(raw: unknown, dotEnv: Map<string, string>): ProjectConfig {
  const root = asObject(raw, "raiz");
  const entrada = asObject(root.entrada, "entrada");
  const identidade = asObject(root.identidadeVisual, "identidadeVisual");
  const paleta = asObject(identidade.paletaCores, "identidadeVisual.paletaCores");
  const legendas = asObject(identidade.legendas, "identidadeVisual.legendas");
  const diretorios = asObject(root.diretorios, "diretorios");
  const formatacao = asObject(root.formatacao, "formatacao");

  const diretorioRaiz = getOverride(
    "DIRETORIO_RAIZ",
    dotEnv,
    asString(root.diretorioRaiz, "diretorioRaiz"),
  );
  if (!isAbsolute(diretorioRaiz)) {
    throw new Error("A configuração 'diretorioRaiz' deve ser um caminho absoluto.");
  }

  const ffmpegPath = getOverride(
    "FFMPEG_PATH",
    dotEnv,
    asString(root.ffmpegPath, "ffmpegPath"),
  );
  const whisperDevice = getOverride(
    "WHISPER_DEVICE",
    dotEnv,
    asString(root.whisperDevice, "whisperDevice"),
  );
  if (whisperDevice !== "cpu" && whisperDevice !== "cuda") {
    throw new Error("A configuração 'whisperDevice' deve ser 'cpu' ou 'cuda'.");
  }

  const urlReferencia =
    entrada.urlReferencia === null
      ? null
      : asString(entrada.urlReferencia, "entrada.urlReferencia");
  if (urlReferencia !== null) {
    let url: URL;
    try {
      url = new URL(urlReferencia);
    } catch {
      throw new Error("A configuração 'entrada.urlReferencia' deve ser uma URL válida ou null.");
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      throw new Error("A URL de referência deve usar HTTP ou HTTPS.");
    }
  }

  const colors = {
    primaria: asString(paleta.primaria, "identidadeVisual.paletaCores.primaria"),
    destaque: asString(paleta.destaque, "identidadeVisual.paletaCores.destaque"),
    fundo: asString(paleta.fundo, "identidadeVisual.paletaCores.fundo"),
  };
  for (const [name, color] of Object.entries(colors)) {
    if (!/^#[0-9A-Fa-f]{6}$/.test(color)) {
      throw new Error(`A cor '${name}' deve estar no formato hexadecimal #RRGGBB.`);
    }
  }

  const subtitleFontWeight = legendas.pesoFonte;
  if (
    typeof subtitleFontWeight !== "number" ||
    !Number.isInteger(subtitleFontWeight) ||
    subtitleFontWeight < 1 ||
    subtitleFontWeight > 1000
  ) {
    throw new Error("A configuração 'identidadeVisual.legendas.pesoFonte' deve ser um inteiro entre 1 e 1000.");
  }
  const subtitleBackgroundOpacity = legendas.opacidadeFundo;
  if (
    typeof subtitleBackgroundOpacity !== "number" ||
    !Number.isFinite(subtitleBackgroundOpacity) ||
    subtitleBackgroundOpacity < 0 ||
    subtitleBackgroundOpacity > 1
  ) {
    throw new Error("A configuração 'identidadeVisual.legendas.opacidadeFundo' deve estar entre 0 e 1.");
  }

  const loudness = formatacao.loudnessAlvoLufs;
  if (typeof loudness !== "number" || !Number.isFinite(loudness) || loudness > 0 || loudness < -70) {
    throw new Error("A configuração 'formatacao.loudnessAlvoLufs' deve estar entre -70 e 0.");
  }

  return {
    diretorioRaiz,
    ffmpegPath,
    whisperDevice,
    modeloWhisper: getOverride(
      "MODELO_WHISPER",
      dotEnv,
      asString(root.modeloWhisper, "modeloWhisper"),
    ),
    entrada: {
      urlReferencia,
      videoBruto: asString(entrada.videoBruto, "entrada.videoBruto"),
    },
    identidadeVisual: {
      paletaCores: colors,
      nomeDaFonte: asString(identidade.nomeDaFonte, "identidadeVisual.nomeDaFonte"),
      legendas: {
        tamanhoFontePx: asPositiveNumber(
          legendas.tamanhoFontePx,
          "identidadeVisual.legendas.tamanhoFontePx",
        ),
        pesoFonte: subtitleFontWeight,
        opacidadeFundo: subtitleBackgroundOpacity,
      },
    },
    diretorios: {
      referencias: asString(diretorios.referencias, "diretorios.referencias"),
      transcricoes: asString(diretorios.transcricoes, "diretorios.transcricoes"),
      temporarios: asString(diretorios.temporarios, "diretorios.temporarios"),
      saida: asString(diretorios.saida, "diretorios.saida"),
      arquivoFinal: asString(diretorios.arquivoFinal, "diretorios.arquivoFinal"),
    },
    formatacao: {
      largura: asPositiveNumber(formatacao.largura, "formatacao.largura"),
      altura: asPositiveNumber(formatacao.altura, "formatacao.altura"),
      fps: asPositiveNumber(formatacao.fps, "formatacao.fps"),
      loudnessAlvoLufs: loudness,
    },
  };
}

export async function loadProjectConfig(projectRoot: string): Promise<ProjectConfig> {
  const dotEnv = await loadDotEnv(projectRoot);
  const configPath = `${projectRoot}/config/projeto.config.json`;
  let contents: string;
  try {
    contents = await readFile(configPath, "utf8");
  } catch (error) {
    throw new Error(`Não foi possível ler config/projeto.config.json: ${messageOf(error)}`);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(contents);
  } catch {
    throw new Error("config/projeto.config.json contém JSON inválido.");
  }

  return parseConfig(raw, dotEnv);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : "erro desconhecido";
}
