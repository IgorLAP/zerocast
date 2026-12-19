# 0014. Invocação assíncrona da Lambda em vez de SQS como gatilho

Status: aceita (fase 3)

## Contexto

O desenho original (spec geral §4.3) punha o SQS na frente do worker: a API publicaria o job na fila e a Lambda consumiria por um mapeamento de origem de eventos. Com esse mapeamento, a AWS consulta a fila continuamente, mesmo vazia, e cada consulta conta como requisição do SQS: são cerca de 650 mil requisições por mês, uns 65% da cota gratuita de 1 milhão, sem nenhuma conversão (estimativa do re:Post; a cobrança das consultas vazias é confirmada pela AWS).

Ligar e desligar o gatilho sob demanda foi avaliado e descartado: três atores (a API ao disparar, o worker ao terminar e a trava de custo) disputariam o mesmo interruptor.

## Decisão

- **A API invoca o worker de forma assíncrona** (`InvocationType=Event`), uma vez por qualidade, com o payload `{ runId, rendition }`. A fila interna da invocação assíncrona da Lambda guarda os eventos e não tem custo de consulta.
- **Configuração assíncrona do worker** (`aws_lambda_function_event_invoke_config`): no máximo 1 nova tentativa e idade máxima do evento de 15 minutos (900 s). Invocações acima da concorrência reservada esperam na fila interna em vez de irem para a DLQ.
- **O SQS fica só como fila de falhas definitivas (DLQ):** `zerocast-worker-dlq`, destino `on_failure` da invocação assíncrona, com retenção de 14 dias. Ninguém consome a DLQ; ela serve de registro para investigação.
- **Montagem do master:** a mesma invocação que fecha a junção monta o master. Quando a junção fecha por uma varredura de execuções vencidas, quem varreu (a API ou a guard) invoca o worker de forma assíncrona com `{ runId, action: 'assemble' }`.
- Se a própria chamada `Invoke` falhar na API (erro da AWS), o run vira `failed` na hora, com motivo; nada fica preso em `queued`.

## Consequências

- Sem conversões, o SQS não recebe requisição nenhuma do pipeline; a fila só é tocada quando uma invocação esgota as tentativas, além das listagens feitas pela medição da trava.
- O worker precisa ser idempotente por `(runId, rendition)`: uma nova tentativa sobrescreve os objetos no R2 e não conta a junção duas vezes.
- A fila interna da Lambda não é visível como uma fila SQS. Um evento que nunca roda (por exemplo, com a concorrência do worker em 0) só aparece como rendition `queued` vencida após 15 minutos, marcada `failed` pela varredura.
- A API precisa de `lambda:InvokeFunction` no worker; a guard também, para a montagem.
