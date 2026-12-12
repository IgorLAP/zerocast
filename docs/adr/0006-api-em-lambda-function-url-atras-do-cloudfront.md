# 0006. API em Lambda com Function URL atrás do CloudFront

Status: aceita (fase 2)

## Contexto

A API NestJS precisa ficar no ar sem custo (spec da fase 2, seções 5.1 e 5.2). A Function URL de uma Lambda tem domínio da AWS (`*.lambda-url.<região>.on.aws`); com ele, o cookie de sessão seria de terceiros e não poderia ser compartilhado com `zerocast.dev` nem com o futuro `admin.zerocast.dev`. A API precisa responder em `api.zerocast.dev`. A forma oficial de trancar a Function URL (OAC) exige que o cliente calcule o SHA-256 do corpo de todo POST/PUT e o envie em `x-amz-content-sha256`, o que complicaria cadastro, login e progresso.

## Decisão

- NestJS em **AWS Lambda** (Node 24, arm64, 512 MB, 10 s, concorrência reservada 5 para limitar abuso), empacotado em um único arquivo e adaptado com `@codegenie/serverless-express`. A cota *always free* (1 M de requisições e 400 mil GB-s por mês) cobre o uso.
- **Function URL com `AuthType NONE`** atrás de uma distribuição **CloudFront** no plano **Free** (US$ 0/mês, sem cobrança de excedente), com certificado ACM em `us-east-1` e `api.zerocast.dev` como CNAME *DNS only* no Cloudflare.
- O CloudFront envia o cabeçalho secreto **`x-origin-secret`**; a API responde 403 a toda requisição sem o valor correto (obrigatório quando `NODE_ENV=production`). O segredo vive no SSM Parameter Store (tier Standard, gratuito), é o mesmo que o Terraform injeta no CloudFront e pode ser rotacionado.
- Comportamento padrão sem cache (`CachingDisabled`), com a política de requisição de origem gerenciada `Managed-AllViewerExceptHostHeader`: todos os cabeçalhos do visitante menos `Host`, todos os cookies e query strings, e os cabeçalhos de localização do CloudFront (entre eles `CloudFront-Viewer-Address`). (Revisto em 2026-12-12: a versão inicial usava uma política própria com lista de cabeçalhos, mas o plano CloudFront Free só aceita políticas gerenciadas.)
- Alternativa adiada: **Lambda Web Functions**, que dispensariam o adaptador do NestJS. Ficaram de fora porque as regiões iniciais não incluíam `sa-east-1`, a cobertura pela cota *always free* não estava confirmada e a proteção recomendada é por OAC. Reavaliar quando houver região e cota confirmadas.
- Descartados: VM gratuita (manter servidor, TLS e atualizações), Render free (hiberna de 30 a 60 s) e proxy do Cloudflare direto na Function URL (exige reescrever `Host`).

## Consequências

- Partida a frio de 1 a 2 s após ociosidade; por isso o site não pode depender da API em tempo de requisição (ADR 0007).
- Quem conhece a URL da Function URL pode chamá-la, mas só passa com o segredo. Rotacionar o segredo exige `apply`, e a Lambda só relê o SSM em uma nova partida a frio.
- O plano CloudFront Free é assinado pelo console (a web ACL criada pelo Terraform seria cobrada por hora até a assinatura valer); o Terraform ignora a web ACL associada (`ignore_changes`).
- A Lambda lê os segredos do SSM na partida a frio (`SSM_PREFIX`), sem Secrets Manager, NAT nem API Gateway.
