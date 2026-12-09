# Decisões técnicas

## Remotion e licença

- **Data da verificação:** 7 de dezembro de 2026.
- **Versão instalada:** Remotion `4.0.549`, fixada exatamente para `remotion`, `@remotion/renderer` e `@remotion/cli`. O comando `npx remotion versions` confirmou que todos os pacotes `@remotion/*` instalados estão na versão `4.0.549`.
- **React:** `19.3.1` e `react-dom` `19.3.1`.
- **Licença escolhida pelo usuário:** Free License.
- **Condição de elegibilidade:** a documentação oficial informa que a Free License cobre indivíduos e organizações/equipes de até 3 pessoas, incluindo automações. A decisão assume que este projeto será usado por um indivíduo ou por uma equipe dentro desse limite. Reavaliar antes de ampliar o uso para uma organização maior ou mudar o contexto de uso.
- **Navegador de renderização:** Chrome Headless Shell instalado pelo Remotion e guardado em `node_modules/.remotion`; a versão observada no ambiente é `158.0.8127.2-remotion-v3`. O Chrome do sistema não é usado como padrão.
- **Status:** as composições `MvpPreview` e `MvpVideo` estão implementadas. O vídeo de teste foi renderizado e validado em 1080 × 1920, 30 FPS, com áudio dentro da tolerância de ±1,5 LUFS. A saída final atual está em `Output/9x16/reel_final.mp4`.

### Fontes consultadas

- [Licença e preços do Remotion](https://www.remotion.dev/docs/license/pricing.md)
- [FAQ oficial sobre licenças](https://www.remotion.dev/docs/license/faq.md)
- [Termos do Remotion 4.0](https://www.remotion.dev/docs/terms-4-0)
- [Registro npm do Remotion](https://registry.npmjs.org/remotion/latest)
- [Registro npm do Remotion CLI](https://registry.npmjs.org/@remotion%2fcli/latest)
