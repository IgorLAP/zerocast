# 0016. Trava mínima de custo

Status: aceita (fase 3)

## Contexto

A spec geral (§7) só libera a demonstração do pipeline com uma trava mínima ativa: medição, nível 1, desligamento do processamento na AWS e aviso no front. A Lambda e o SQS cobrariam o excedente da cota gratuita, e um recrutador (ou um abuso) pode disparar conversões sem o Igor estar online. As cotas valem por conta, não por projeto: a conta da AWS tem outros usos e a da Cloudflare tem ao menos o bucket do estado do Terraform (ADR 0008).

O AWS Budgets e o `GetMetricData` do CloudWatch não estão na cota gratuita que este projeto aceita; o `GetMetricStatistics` está.

## Decisão

- **Medição de hora em hora:** o EventBridge Scheduler (`zerocast-guard-hourly`, `rate(1 hour)`, sem novas tentativas) invoca a Lambda `zerocast-guard` (256 MB, 60 s, concorrência reservada 1), que vive no `apps/worker` como segundo handler.
- **Escopo: a conta inteira no mês corrente (UTC).**
  - AWS, região `sa-east-1`, por `GetMetricStatistics`: invocações e duração de todas as Lambdas da região (listadas por `ListFunctions`), convertidas em requisições e GB-s (duração × memória de cada função), e as requisições de todas as filas SQS da região (`ListQueues`).
  - Cloudflare, pela API GraphQL de análise: armazenamento e operações classe A e classe B de todos os buckets R2 da conta, com um token só de leitura de análise (`Account Analytics: Read`) no SSM.
- **Snapshot:** cada medição bem-sucedida grava em `usage_snapshots` o valor de cada métrica com o limite gratuito correspondente (Lambda: 1 milhão de requisições e 400 mil GB-s; SQS: 1 milhão de requisições; R2: 10 GB, 1 milhão de operações classe A e 10 milhões de classe B). A tabela alimenta o painel público da fase 5.
- **Nível 1:** qualquer métrica em 80% ou mais do limite mensal trava. A guard grava `cost_lock.locked = true` com o motivo, marca na hora os runs `queued`/`processing` e as renditions pendentes como `failed` ("pausada pela trava de custo") e põe a concorrência reservada do worker em **0** (`PutFunctionConcurrency`). A API recusa runs novos com `423 cost_lock`, e a página mostra o aviso de demonstração pausada.
- **Falha fechada:** 3 medições seguidas com erro travam com o motivo "medição indisponível", com o mesmo tratamento.
- **Concorrência normal do worker:** reservada em 8 (dois runs simultâneos com as 4 qualidades em paralelo), definida no Terraform (`worker_reserved_concurrency`) e repassada à API em `WORKER_RESERVED_CONCURRENCY`.
- **Liberação só manual,** pelo admin: `POST /admin/cost-lock/release` (papel `admin`; `demo_admin` recebe 403) volta a concorrência do worker para 8 com `PutFunctionConcurrency` (não `DeleteFunctionConcurrency`, que deixaria o worker sem teto) e só então destrava. A trava não se desfaz na virada do mês.
- **Fica para a fase 5:** e-mail ao admin, nível 2 (pausar a reprodução), painel público de uso e AWS Budgets.

## Consequências

- O worker desligado pela concorrência 0 não roda nem os eventos que já estavam na fila interna da Lambda; eles expiram e as renditions são marcadas pela varredura.
- A detecção não é instantânea: entre duas medições passa até 1 hora, e as métricas do CloudWatch chegam com alguns minutos de atraso. A margem de 20% até o limite, somada aos tetos de concorrência (API 5, worker 8) e à cota diária de 20 runs, cobre esse intervalo, mas no limite. A conta do pior caso, em GB-s da Lambda (cota de 400 mil por mês):
  - worker saturado por 1 hora: 8 × 2 GB × 3600 s = 57.600 GB-s/h, cerca de 14,4% da cota;
  - API saturada: 5 × 0,5 GB × 3600 s = 9.000 GB-s/h, cerca de 2,25%;
  - atraso das métricas do CloudWatch (~10 min com os dois saturados): cerca de 2,8%;
  - cauda das execuções em voo depois da concorrência 0 (8 × 2 GB × 300 s): cerca de 1,2%;
  - total: cerca de 20,6%, ou seja, partindo de 79,9% (logo abaixo do limiar) o mês chega a ~100% da cota.

  É um cenário patológico: todas as conversões estourando o timeout, com a nova tentativa da Lambda, durante 1 hora seguida (a cota diária de 20 runs, com 4 qualidades e uma nova tentativa cada a 300 s, ainda permite isso). O uso normal fica muito longe disso, mas a margem não sobra. O `worker_timeout_s` (hoje 300 s) deve ser revisto com o tempo medido por rendition no passo 9 do guia (`docs/infra/fase-3.md`): um timeout mais próximo do tempo real encurta tanto a hora saturada quanto a cauda.
- A medição da conta inteira pode travar a demonstração por causa de outro uso da conta; é intencional, porque a cobrança também seria da conta inteira.
- Uso em outras regiões da AWS fica fora da medição; a conta só usa `sa-east-1`, e o Igor confere a página de Free Tier no fim do mês.
- O Terraform só define a concorrência do worker na criação (`ignore_changes`), para não desfazer a trava em um `apply`.
- Os nomes dos campos da API GraphQL da Cloudflare (`r2StorageAdaptiveGroups`, `r2OperationsAdaptiveGroups`) só são conferidos em produção; se estiverem errados, a falha fechada trava a demonstração após 3 horas, em vez de deixá-la sem medição.
