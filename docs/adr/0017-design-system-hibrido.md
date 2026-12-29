# 0017. Design System híbrido: classes CSS e Web Components em Lit

Status: aceita (fase 4)

## Contexto

A fase 4 traz um segundo front, o admin em Angular, ao lado do site em Next (React 19). Os dois precisam da mesma cara e de alguns componentes com comportamento: o aviso (`<zc-toaster>`), o indicador de status de conversão com cronômetro e o diálogo de confirmação. Até aqui o `packages/design-system` tinha só os tokens (`tokens.css`).

Abordagens consideradas (spec da fase 4, §5.1):

| Abordagem | Trade-off | Decisão |
|---|---|---|
| A. Só tokens e classes CSS; cada framework escreve seus wrappers | Barata e segura para SSR e formulários, mas o compartilhamento é só visual e o comportamento é escrito duas vezes | descartada como solução única; vale para os primitivos |
| B. Tudo em Web Components | História de micro-frontend mais forte, mas flash no SSR do Next, formulário e acessibilidade difíceis com Shadow DOM e testes parciais no jsdom | descartada como solução única; vale para os componentes com comportamento |
| C. Uma biblioteca por framework, só tokens em comum | Mais idiomática, mas duplica tudo e quase anula o Design System compartilhado | descartada |
| **Híbrido: A para primitivos, B para componentes com comportamento** | O mesmo `<zc-toaster>` roda nos dois frameworks, sem brigar com SSR nem com formulário | **escolhida** |

## Decisão

- **Tokens:** `tokens.css` (CSS custom properties) continua a base de tudo.
- **Primitivos em classes CSS** com prefixo `zc-` (`components.css`): botão, campo, tabela, aviso e layout. O HTML continua nativo (`<button>`, `<label>`, `<input>`), então acessibilidade e formulários ficam como o navegador entrega.
- **Componentes com comportamento em Web Components com Lit**, exportados em `@zerocast/design-system/elements`. O `index.ts` registra cada elemento só se ainda não estiver definido, para tolerar o módulo avaliado duas vezes (HMR, dois bundles).
- **Lit sem decorators** (`static properties` e `declare` nos campos), para não mexer no `tsconfig.base.json` nem depender de `experimentalDecorators`. Campo de classe com inicializador esconderia o acessor reativo do Lit (`useDefineForClassFields` vale com `target: es2022`), por isso os valores iniciais ficam no construtor.
- **Light DOM ou Shadow DOM, por componente,** com uma regra: nada de formulário ou rótulo atravessando a fronteira do Shadow DOM. O `<zc-status>` usa Light DOM (`createRenderRoot()` devolve o próprio elemento) e herda as classes `zc-*` da página.
- **Testes em navegador real:** modo browser do Vitest com Playwright e Chromium headless, porque o jsdom tem suporte parcial a custom elements. O CI instala o Chromium (`playwright install --with-deps chromium`) antes do `nx affected`. O `@vitest/browser` fica na mesma versão do `vitest` do repositório (3.2.7).
- **Integração:** o React 19 consome custom elements direto; no Angular, `CUSTOM_ELEMENTS_SCHEMA` nos componentes que os usam.

## Consequências

- O comportamento compartilhado é escrito e testado uma vez só, e os dois apps ficam com a mesma marcação.
- No SSR do Next, o elemento só ganha conteúdo depois de carregado o JavaScript. Onde ele aparecer no primeiro render, o espaço é reservado com `:not(:defined)` para não haver salto.
- O CI fica mais lento e mais pesado: o passo de instalação do Chromium baixa o navegador e as bibliotecas do sistema a cada execução. Se pesar, o próximo passo é cachear `~/.cache/ms-playwright`, como já é feito com o binário do Cypress.
- Rodar os testes do `design-system` na máquina exige o Chromium do Playwright instalado (`pnpm --filter @zerocast/design-system exec playwright install chromium`).
- Com Light DOM, o CSS da página alcança o interior do componente; isso é desejado para os primitivos `zc-*`, mas cada componente precisa de nomes de classe próprios (`zc-status__*`) para não colidir.
