# 0005. hls.js com fallback para HLS nativo

Status: aceita (fase 1)

## Contexto

Chrome, Firefox e Edge não tocam HLS nativamente; o Safari sim. O Safari do iPhone, em particular, pode não ter Media Source Extensions (MSE), então hls.js não funciona ali e é preciso entregar o manifesto direto ao `<video>`. Além disso, a restrição de custo exige não baixar mais dados do que o necessário.

## Decisão

- O hook `useHls` usa **hls.js** quando `Hls.isSupported()` (há MSE) e, caso contrário, atribui o master ao `src` do `<video>` se o navegador reporta suporte a `application/vnd.apple.mpegurl` (HLS nativo). Sem nenhum dos dois, o player mostra "Seu navegador não suporta a reprodução deste vídeo.".
- Configuração em `hls-config.ts`: `capLevelToPlayerSize: true` (não baixa qualidade maior que o tamanho do player), `maxBufferLength: 30` e `maxMaxBufferLength: 60` (sem bufferizar muito além de 30 s) e `startLevel: -1` (início automático).
- Erros de rede e de mídia nunca deixam um spinner infinito: o player exibe mensagens em pt-BR e tenta uma recuperação de erro de mídia; falha de legenda não interrompe o vídeo.
- A seleção manual de qualidade é rotulada pela largura (360p a 1080p); no modo nativo não há seletor, pois o navegador decide.

## Consequências

- Funciona nos navegadores relevantes com um caminho principal (hls.js) e um de reserva (nativo).
- hls.js adiciona peso ao bundle do player; o código fica em componente cliente isolado.
- No modo nativo, o controle de qualidade e o limite de buffer ficam a cargo do navegador.
