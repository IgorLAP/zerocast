# 0008. Terraform com estado no R2

Status: aceita (fase 2)

## Contexto

A infraestrutura da API precisa ser código versionado (spec da fase 2, seções 5.4 e 6), com AWS e Cloudflare no mesmo repositório, e o projeto tem de continuar a custo zero. O Terraform foi escolhido pelo peso no mercado, apesar de não cair nas provas AWS; o Igor compensa conferindo cada recurso no console. O estado precisa ficar em algum lugar privado e gratuito.

## Decisão

- **Terraform 1.17.x** em `infra/terraform/`, com os providers `hashicorp/aws` (região `sa-east-1`, mais um alias `us-east-1` para o certificado do CloudFront) e `cloudflare/cloudflare`, e `.terraform.lock.hcl` versionado para Linux, Windows e macOS ARM.
- **Estado em um bucket R2 privado e separado da mídia** (`zerocast-tfstate`), pelo backend `s3`, com lock por arquivo (`use_lockfile`). O endpoint vem de `backend.hcl` e as credenciais do R2 de variáveis da sessão; nada disso é versionado.
- O Terraform gerencia Lambda e papel, Function URL, CloudFront, ACM, provedor OIDC do GitHub, papel de deploy e registros DNS (`api`, validação do ACM, Resend). **Não** gerencia Neon, Resend, Vercel, o bucket de estado, os valores dos parâmetros SSM (para não irem ao estado), a assinatura do plano CloudFront Free nem os recursos da fase 1.
- O `terraform apply` é manual e local (Igor); o CI só roda `fmt -check` e `validate`. O código da Lambda é publicado depois pelo workflow `deploy-api`, com OIDC e sem chave fixa (o Terraform ignora `filename` e `source_code_hash`).
- O primeiro deploy é feito por `apply` com o zip inicial da API, e migrações e seed rodam localmente, porque o GitHub só dispara `workflow_dispatch` e `workflow_run` de workflows que já existem na `main`.

## Consequências

- Infraestrutura reproduzível e revisável em PR, sem custo de armazenamento de estado.
- Se o R2 não aceitar o lock por arquivo, o guia manda removê-lo e executar um `apply` por vez.
- Quem aplica precisa das credenciais do R2 e do Cloudflare na sessão do terminal; segredos nunca entram em arquivo versionado.
- Passar o `apply` para o CI fica para quando o fluxo estiver estável.
