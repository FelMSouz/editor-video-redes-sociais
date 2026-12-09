# MVP — Editor de vídeo para redes sociais

**Status:** transcrição e renderização vertical integradas e validadas com o vídeo de teste.

Este documento registra uma primeira versão mínima e verificável do projeto. O MVP deve transformar um vídeo local em um Reel vertical, com transcrição e legendas, usando a configuração do projeto.

## Objetivo

Executar localmente um fluxo completo para um vídeo por vez:

1. Validar a configuração e a entrada.
2. Extrair o áudio e transcrever a fala em português.
3. Gerar arquivos de transcrição e legenda.
4. Renderizar um vídeo vertical com a identidade visual configurada.
5. Validar e informar os arquivos gerados.

## Escopo incluído

- Entrada por **arquivo de vídeo original, sem edição**, dentro de `Bruto/`.
- A mídia original em `Bruto/` é somente leitura para o pipeline: nunca sobrescrever nem editar o arquivo de origem. Intermediários vão para `Temp/`, transcrições para `Transcricoes/` e o vídeo final para `Output/`.
- Uso opcional de imagens e vídeos em `Referencias/` como orientação visual; esses materiais não substituem o vídeo bruto. A análise automática de referências não faz parte deste MVP.
- Processamento de uma entrada por execução.
- Extração de áudio mono a 16 kHz com FFmpeg.
- Transcrição em português com faster-whisper e timestamps por palavra.
- Exportação da transcrição em JSON e das legendas em SRT para `Transcricoes/`.
- Renderização de um vídeo MP4 vertical, em 1080 × 1920 e 30 FPS.
- Enquadramento central fixo como comportamento inicial.
- Legendas sincronizadas por palavra, em blocos de até duas linhas, com fonte definida na configuração.
- Estilo atual das legendas: Montserrat 35 px, peso 700, branco sobre fundo preto com 50% de opacidade.
- Normalização de loudness para o valor configurado.
- Saída em `Output/9x16/reel_final.mp4`.
- Arquivos temporários em `Temp/`.
- Arquivos de transcrição em `Transcricoes/`.
- Mensagens explícitas para configuração inválida, entrada ausente e falhas nas etapas.
- Gravação de arquivos somente dentro da pasta raiz do projeto.

## Fora do escopo

Estas funcionalidades ficam para versões futuras:

- Download de vídeos por URL com `yt-dlp`.
- HyperFrames.
- Edição automática ou seleção de trechos por IA.
- Detecção automática de rosto ou reenquadramento dinâmico.
- Storyboard e edição de cenas.
- Música de fundo, efeitos sonoros e títulos animados.
- Formatos 1:1 e 16:9.
- Interface gráfica ou painel web.
- APIs pagas ou envio de mídia para serviços externos.

As propostas discutidas para versões futuras estão registradas em [`MelhoriasFuturas/roadmap.md`](../MelhoriasFuturas/roadmap.md).

## Configuração usada

O arquivo principal é [`config/projeto.config.json`](../config/projeto.config.json). Ele define a entrada local, diretórios, modelo e dispositivo Whisper, identidade visual e parâmetros de saída.

Materiais visuais opcionais devem ser colocados em `Referencias/`, cujo caminho é definido em `diretorios.referencias`. Eles podem orientar decisões de estilo, enquadramento e composição, mas não são usados como mídia-fonte nem alterados pelo processamento.

O arquivo [`.env.example`](../.env.example) serve como referência para sobrescritas locais. Um `.env` real não deve ser versionado nem conter valores que não sejam necessários ao ambiente local.

O XML [`agente_edicao_video.xml`](../agente_edicao_video.xml) descreve o fluxo geral do agente. O MVP limita a execução à entrada local; o fluxo de URL do XML não faz parte deste escopo.

### Diagnóstico do ambiente

Execute `npm run doctor` na raiz do projeto. O comando compila o diagnóstico e verifica a configuração, os caminhos, Node.js, FFmpeg/FFprobe, faster-whisper e a compatibilidade do PyAV com a versão instalada do faster-whisper, além do Remotion. Pendências de dependências são informadas no terminal; o comando retorna código de erro enquanto houver bloqueios.

### Extração de áudio e transcrição

Execute `npm run transcribe` para extrair o áudio do vídeo configurado em `entrada.videoBruto` e transcrevê-lo em português com faster-whisper. O áudio intermediário é mono, PCM, 16 kHz e fica em `Temp/` apenas durante a execução. O comando gera `Transcricoes/transcricao.json`, com timestamps por segmento e palavra, e `Transcricoes/transcricao.srt`. Ele preserva o vídeo original e não sobrescreve transcrições existentes; mova ou remova os arquivos de saída antes de executar novamente.

Na primeira execução, faster-whisper pode baixar os pesos do modelo configurado para o cache local. O vídeo e o áudio permanecem no projeto e não são enviados a um serviço externo.

### Renderização vertical

Execute `npm run render` depois de gerar a transcrição. O comando valida que a transcrição corresponde ao vídeo configurado, normaliza o áudio para o loudness alvo e renderiza a composição `MvpVideo` em `Output/9x16/reel_final.mp4`. O vídeo é centralizado e recortado para preencher o formato vertical. As legendas usam os timestamps por palavra para avançar em blocos de até duas linhas, no alto do quadro, com Montserrat a 35 px e peso 700, texto branco e fundo preto a 50% de opacidade. A saída existente não é sobrescrita; mova-a ou remova-a antes de renderizar novamente.

Ao final, o comando valida resolução, FPS e loudness (tolerância de ±1,5 LUFS). Intermediários de áudio e renderização ficam em `Temp/` somente durante a execução e são removidos ao final.

## Critérios de aceite

O MVP será considerado funcional quando:

1. A configuração for lida e validada antes do processamento.
2. O programa recusar uma entrada inexistente, fora de `Bruto/` ou fora da pasta do projeto, informando o motivo.
3. O processamento preservar o arquivo original, sem alterá-lo ou sobrescrevê-lo.
4. Um vídeo local válido produzir `Transcricoes/transcricao.json` e `Transcricoes/transcricao.srt`.
5. O vídeo final existir em `Output/9x16/reel_final.mp4`, com resolução 1080 × 1920 e 30 FPS.
6. A saída incluir legendas legíveis, sincronizadas por palavra, e aplicar a família tipográfica configurada, desde que a fonte esteja disponível.
7. O loudness final corresponder ao valor definido em `formatacao.loudnessAlvoLufs`, dentro de ±1,5 LUFS.
8. Uma falha interromper o fluxo com indicação da etapa, sem apresentar sucesso falso.
9. Nenhum arquivo criado pelo processamento ficar fora da raiz do projeto.

## Etapas sugeridas de implementação

1. Criar o esqueleto executável e um comando de diagnóstico para verificar configuração e ferramentas. **Concluído.**
2. Implementar validação da configuração, caminhos e arquivo de entrada. **Concluído para diagnóstico e transcrição.**
3. Implementar extração de áudio e transcrição JSON/SRT. **Concluído e validado com o vídeo de teste.**
4. Implementar a composição e renderização do vídeo vertical com vídeo bruto e legendas. **Concluído.**
5. Validar a saída final com o vídeo de teste e documentar como executar o fluxo. **Concluído para o teste atual.**

## Situação atual e bloqueios

O projeto tem comandos para diagnóstico (`npm run doctor`), transcrição (`npm run transcribe`) e renderização (`npm run render`).

O ambiente já tem Node.js, FFmpeg e FFprobe. faster-whisper `1.2.1` e PyAV `18.1.1` estão instalados no ambiente virtual `.venv` e registrados em [`requirements.txt`](../requirements.txt). Remotion `4.0.549`, `@remotion/cli`, `@remotion/renderer`, React e o Chrome Headless Shell correspondente estão instalados; a decisão de versão e licença está registrada em [`decisoes.md`](decisoes.md). O vídeo de teste em `Bruto/` foi transcrito para JSON e SRT, integrado à composição e renderizado em `Output/9x16/reel_final.mp4`. A versão atual usa Montserrat 35 px, peso 700, texto branco e fundo preto com 50% de opacidade. O arquivo final tem 53,6 segundos, 1080 × 1920, 30 FPS e loudness dentro da tolerância de ±1,5 LUFS. A inspeção visual confirmou enquadramento e legibilidade das legendas; o diagnóstico do ambiente também passou.

Para renderizar a prévia gráfica: `npm run remotion:preview`. O MP4 de teste é gravado em `Temp/remotion-preview.mp4`.
