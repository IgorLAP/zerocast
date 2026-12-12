# 0011. Resend para e-mail transacional

Status: aceita (fase 2)

## Contexto

O cadastro exige confirmação de e-mail (spec da fase 2, seção 5.7). O envio precisa ser gratuito e permanente, de preferência bloqueando em vez de cobrar excedente. O Amazon SES não tem cota gratuita permanente fora do EC2.

## Decisão

- **Resend**, plano Free (100 e-mails por dia, 3.000 por mês), remetente `no-reply@zerocast.dev`. O domínio é verificado por registros DNS (MX e TXT) que o Terraform cria a partir de `resend_dns_records`, copiados do painel do Resend.
- A chave da API fica no SSM (`/zerocast/api/RESEND_API_KEY`), com permissão de envio restrita ao domínio.
- Interface `Mailer` com três implementações escolhidas por `MAILER`: `resend` (produção), `log` (desenvolvimento) e `file` (os testes E2E leem o link de confirmação do arquivo de saída). Fora da produção nenhum e-mail real é enviado.

## Consequências

- Não há recuperação de senha por e-mail nesta fase.
- O limite diário do Resend é um teto natural contra abuso de cadastro, somado aos rate limits da API.
- Trocar de provedor exige só uma nova implementação de `Mailer`.
