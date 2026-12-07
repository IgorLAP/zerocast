# 0002. HLS com fMP4 e ladder escolhido por largura

Status: aceita (fase 1)

## Contexto

O objetivo é entrega adaptativa com custo de infraestrutura zero. Os filmes oficiais da Blender são widescreen (Sintel 1920x818, Tears of Steel 1920x800), então escolher qualidades por altura (1080p, 720p...) excluiria ou distorceria vídeos que não têm 1080 linhas.

## Decisão

- Formato: HLS com segmentos fMP4 (`init.mp4` + `seg_00001.m4s`), segmentos de 6 s, GOP fixo de 2 s, `independent_segments`. fMP4 é aceito por hls.js e pelo HLS nativo do Safari e deixa a porta aberta para CMAF.
- Ladder fixo em `tools/media/src/ladder.ts`: 1080p (largura 1920, 5000 kbps), 720p (1280, 2800), 480p (854, 1400) e 360p (640, 800), áudio AAC 128 kbps.
- A seleção é pela **largura** da fonte (`selectLadder`): entram as qualidades cuja largura não excede a da fonte, e a menor sempre existe. A altura sai do aspecto original (`scale=W:-2`), sem tarja preta.
- O rótulo mostrado ao usuário também vem da largura (`labelForWidth`).
- O master `master.m3u8` é gerado pela ferramenta (não pelo FFmpeg), com `BANDWIDTH` = (maxrate + áudio) e `AVERAGE-BANDWIDTH` = (vídeo + áudio).

## Consequências

- Os três filmes ocupam poucos GB no total, abaixo do limite de 4 GB escolhido para caber nos 10 GB-mês do R2 com folga.
- Cada filme é codificado uma vez por qualidade (4 execuções do FFmpeg), o que é lento, mas acontece offline e uma só vez.
- Fontes com largura fora da tabela (por exemplo 1440) recebem a qualidade imediatamente inferior, nunca ampliada.
