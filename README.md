# Editor de vídeo para redes sociais

Pipeline local que transforma um vídeo bruto em um vídeo vertical 9:16 com transcrição, legendas e áudio normalizado. O fluxo atual é executado localmente com FFmpeg, faster-whisper e Remotion.

## Estado atual

O fluxo completo já foi testado com um vídeo de 53,6 segundos. O arquivo final tem resolução 1080 × 1920, 30 FPS e áudio normalizado para aproximadamente -14 LUFS.

As legendas são sincronizadas a partir dos timestamps por palavra e exibidas em blocos de até duas linhas. O estilo atual é Montserrat, 35 px, peso 700, texto branco e fundo preto com 50% de opacidade.

O pipeline processa uma entrada por execução. O vídeo original é mantido em `Bruto/` e tratado como somente leitura; os resultados publicados ficam em `Transcricoes/` e `Output/9x16/`.

## Requisitos

- Node.js 20 ou superior e npm.
- Python 3.12 (versão usada no teste).
- FFmpeg e FFprobe; o FFmpeg precisa incluir os encoders H.264 (`libx264`) e AAC.
- Fonte Montserrat instalada no sistema.
- Espaço em disco para os vídeos de entrada, intermediários e renderizações.

O Remotion usa o Chrome Headless Shell correspondente à sua versão. O comando de instalação está na seção abaixo. Na primeira transcrição, o faster-whisper pode baixar os pesos do modelo para o cache local do usuário.

## Preparar o ambiente

Na raiz do projeto:

```bash
npm ci
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
npx remotion browser ensure
```

No Ubuntu/Linux Mint, se Montserrat ainda não estiver instalada:

```bash
sudo apt install fonts-montserrat
```

Copie [`.env.example`](.env.example) para `.env` e ajuste `DIRETORIO_RAIZ` e os caminhos locais, se necessário. O arquivo `.env` é local e não deve ser compartilhado ou versionado.

Confirme o ambiente:

```bash
npm run doctor
```

O diagnóstico compila o TypeScript e verifica Node.js, configuração, caminhos, FFmpeg/FFprobe, faster-whisper, compatibilidade do PyAV, Remotion e Chromium.

## Comandos disponíveis

Todos os comandos devem ser executados na raiz do projeto.

| Comando | Função |
|---|---|
| `npm run build` | Compila o TypeScript para `dist/`. |
| `npm run doctor` | Compila e verifica configuração, Node.js, FFmpeg/FFprobe, Python, faster-whisper, PyAV, Remotion e o navegador do Remotion. |
| `npm run transcribe` | Compila, extrai o áudio e gera a transcrição JSON e SRT. |
| `npm run render` | Compila, valida a transcrição e renderiza o MP4 vertical final. |
| `npm run remotion:preview` | Renderiza uma cartela gráfica de teste de 3 segundos. |

`transcribe` e `render` executam o build automaticamente. O `doctor` é recomendado depois de instalar ou alterar dependências.

## Executar o pipeline

1. Coloque o vídeo original em `Bruto/`.
2. Em [`config/projeto.config.json`](config/projeto.config.json), ajuste `entrada.videoBruto` para o caminho relativo do arquivo, por exemplo `Bruto/meu_video.mp4`.
3. Gere a transcrição:

   ```bash
   npm run transcribe
   ```

   Isso cria `Transcricoes/transcricao.json` (segmentos e timestamps por palavra) e `Transcricoes/transcricao.srt`.

4. Renderize o vídeo final:

   ```bash
   npm run render
   ```

   O resultado é `Output/9x16/reel_final.mp4`.

O pipeline não altera o vídeo original. O áudio intermediário e os arquivos temporários de renderização ficam em `Temp/` durante a execução e são removidos ao final.

### Arquivos gerados

| Etapa | Arquivo | Conteúdo |
|---|---|---|
| Transcrição | `Transcricoes/transcricao.json` | Segmentos, palavras e timestamps usados pelo renderizador. |
| Transcrição | `Transcricoes/transcricao.srt` | Legendas para inspeção ou uso externo. |
| Renderização | `Output/9x16/reel_final.mp4` | Vídeo vertical 1080 × 1920, 30 FPS e áudio normalizado. |

O renderizador verifica se a transcrição foi gerada para o mesmo vídeo configurado em `entrada.videoBruto`. Isso evita publicar legendas de uma entrada diferente.

### Proteção contra sobrescrita

Os comandos não sobrescrevem transcrições nem o vídeo final existente. Para processar novamente, mova os arquivos anteriores para outro nome ou pasta antes de executar os comandos. Se mudar o vídeo de entrada, gere uma transcrição nova antes de renderizar.

As pastas de saída podem ser limpas apenas depois de confirmar que os arquivos antigos não são necessários. O pipeline cria as pastas configuradas quando elas ainda não existem.

### Prévia gráfica

```bash
npm run remotion:preview
```

Esse comando cria uma cartela de teste de 3 segundos em `Temp/remotion-preview.mp4`; ela valida a composição gráfica, mas não usa o vídeo bruto. Para gerar a edição completa, use `npm run render`.

## Configuração

O arquivo [`config/projeto.config.json`](config/projeto.config.json) controla a entrada, diretórios, modelo e dispositivo Whisper, FFmpeg, dimensões, FPS, loudness alvo e padrão visual das legendas (fonte, cores, tamanho, peso e opacidade do fundo). O pipeline aplica esse padrão a cada vídeo renderizado e valida a resolução, o FPS e o loudness da saída.

O `.env` pode sobrescrever somente estas variáveis, com precedência variável do sistema > `.env` > JSON:

- `DIRETORIO_RAIZ`
- `FFMPEG_PATH`
- `WHISPER_DEVICE` (`cpu` ou `cuda`)
- `MODELO_WHISPER`

A fonte e o estilo das legendas são definidos em `identidadeVisual` no arquivo de configuração. O layout e o posicionamento das legendas continuam definidos na composição em [`src/remotion/Composition.tsx`](src/remotion/Composition.tsx).

### Sobrescritas por ambiente

A precedência dos valores é: variável do processo, `.env`, depois `config/projeto.config.json`. Use `.env` para caminhos específicos da máquina sem alterar o arquivo de configuração compartilhado. Apenas as quatro variáveis listadas acima são reconhecidas; outras chaves são ignoradas.

Para usar GPU, configure `WHISPER_DEVICE=cuda` somente se o ambiente Python e os drivers CUDA forem compatíveis com a instalação local. O diagnóstico deve ser executado novamente após essa alteração.

## Estrutura de pastas

| Pasta | Uso |
|---|---|
| `Bruto/` | Vídeo original, tratado como somente leitura pelo pipeline. |
| `Referencias/` | Materiais visuais de referência; não são analisados automaticamente pelo MVP. |
| `Transcricoes/` | Transcrição JSON e legendas SRT. |
| `Temp/` | Áudio e arquivos temporários de processamento. |
| `Output/9x16/` | Vídeo final e versões anteriores preservadas. |
| `config/` | Configuração do projeto. |
| `src/` | Diagnóstico, comandos do pipeline e composição Remotion. |
| `scripts/` | Adaptador Python para faster-whisper. |
| `docs/` | Escopo, decisões técnicas e critérios do MVP. |
| `MelhoriasFuturas/` | Backlog de funcionalidades ainda não implementadas. |

`Bruto/`, `Referencias/`, `Transcricoes/`, `Temp/` e `Output/` são ignoradas pelo Git, exceto os arquivos `.gitkeep`. Não adicione vídeos, transcrições ou saídas ao controle de versão sem revisar privacidade e direitos de uso.

## Privacidade e limites do MVP

O processamento de vídeo e áudio ocorre localmente; o pipeline não envia a mídia para uma API. Os pesos do faster-whisper podem ser baixados da internet na primeira execução e ficam no cache local do usuário.

Download de vídeos por URL, uso de URLs do YouTube como referência, análise automática da pasta `Referencias/`, seleção inteligente de trechos e reenquadramento automático ainda não estão implementados. A presença de `entrada.urlReferencia` na configuração ou no XML não habilita essas funções.

## Solução de problemas

- **`npm run doctor` indica dependência pendente:** confirme `npm ci`, a instalação do `.venv` e `npx remotion browser ensure`; execute o diagnóstico novamente.
- **Vídeo bruto não encontrado:** confira se `entrada.videoBruto` é relativo à raiz e começa com `Bruto/`.
- **Transcrição já existe:** preserve ou mova `Transcricoes/transcricao.json` e `Transcricoes/transcricao.srt` antes de executar `npm run transcribe` novamente.
- **Saída já existe:** preserve ou mova `Output/9x16/reel_final.mp4` antes de executar `npm run render` novamente.
- **Erro de fonte:** instale Montserrat no sistema ou ajuste `identidadeVisual.nomeDaFonte`; a fonte precisa estar disponível no ambiente que executa o Remotion.
- **Erro de FFmpeg:** confirme que o caminho em `FFMPEG_PATH` aponta para o executável e que FFmpeg/FFprobe incluem os encoders H.264 (`libx264`) e AAC.

## Licença do Remotion

O projeto usa Remotion 4.0.549 sob a Free License escolhida pelo usuário. A elegibilidade documentada cobre indivíduos ou equipes/organizações de até três pessoas; reavalie a licença se o contexto de uso mudar. Veja [docs/decisoes.md](docs/decisoes.md).

## Documentação relacionada

- [Escopo, uso e critérios do MVP](docs/MVP.md)
- [Decisões técnicas e licença](docs/decisoes.md)
- [Melhorias futuras](MelhoriasFuturas/roadmap.md)
- [Descrição do agente](agente_edicao_video.xml)
