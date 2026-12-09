# Melhorias futuras e próximas fases

**Status:** backlog para avaliação. Nenhum item desta lista é considerado implementado ou aprovado automaticamente.

Este arquivo reúne melhorias já discutidas e serve para registrar novas propostas em conversas futuras. A ordem abaixo é uma sugestão; cada item deve ser avaliado antes de entrar no escopo de desenvolvimento.

## Regra de evolução

- Concluir e validar os critérios do [MVP](../docs/MVP.md) antes de ampliar o escopo.
- Ao avaliar uma melhoria, considerar benefício, esforço, dependências, custo, licenças, privacidade e direitos de uso do material.
- Não ativar serviços pagos, APIs externas ou ferramentas com requisitos de licença sem decisão explícita do usuário.
- Manter os vídeos brutos em `Bruto/` separados dos materiais de referência em `Referencias/`.

## Próxima fase — referências e produtividade

1. **Referências por URL do YouTube**
   - Criar uma lista própria, por exemplo `referencias.urlsYoutube`, no `config/projeto.config.json`.
   - Não reutilizar `entrada.urlReferencia`, que representa o vídeo-fonte a editar.
   - Se a lista estiver vazia, considerar somente arquivos locais em `Referencias/` e não acessar a rede.
   - Se houver URLs, a proposta é usá-las junto com os arquivos locais, nunca como substitutas do vídeo bruto.
   - Definir e implementar um método autorizado para acessar/analisar os vídeos. `yt-dlp` ainda não está integrado a essa funcionalidade.
   - Manter qualquer material obtido por URL dentro da árvore do projeto e separado de `Bruto/`.

2. **Análise automática das referências**
   - Identificar características visuais como enquadramento, ritmo, composição e estilo de legendas.
   - Apresentar as observações ao usuário antes de aplicá-las, sem copiar automaticamente conteúdo protegido.

3. **Ferramentas de revisão**
   - Pré-visualização de frames.
   - Marcação interativa de trechos do vídeo bruto.
   - Exibição do status e retomada de etapas interrompidas.

## Fases posteriores — edição e formatos

- Sugestão de trechos e storyboard assistidos por IA, com confirmação do usuário.
- Detecção de rosto e reenquadramento automático, mantendo ajuste manual.
- Exportação nos formatos 1:1 e 16:9.
- Música de fundo, efeitos sonoros e títulos animados, com controles de volume e identidade visual.
- Interface gráfica ou painel web local.

## Extensão opcional

- **HyperFrames:** avaliar necessidade, compatibilidade, requisitos técnicos e licença antes de qualquer integração. Permanece fora do MVP e só deve ser ativado após decisão explícita.

## Ingestão de vídeo-fonte por URL

O download de um vídeo destinado a ser editado é diferente do uso de uma URL como referência visual. Se a ingestão por URL for desenvolvida, ela deve continuar separada dos materiais de referência, salvar o vídeo-fonte em `Bruto/` e respeitar os termos da plataforma e os direitos aplicáveis.

## Novas propostas a avaliar

Registre futuras ideias aqui antes de incorporá-las ao escopo:

| Proposta | Benefício esperado | Dependências, custo ou riscos | Decisão |
|---|---|---|---|
|  |  |  | Pendente |
