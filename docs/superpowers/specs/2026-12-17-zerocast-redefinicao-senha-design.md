# zerocast — Redefinição de senha (design curto)

Data: 2026-12-17 · Aprovado pelo Igor em 2026-12-17 · Antecede a fase 3 (feita fora dela, em PR próprio).

## Intenção

Quem esqueceu a senha hoje não tem saída: o cadastro repetido não troca a senha (proteção contra tomada de conta, spec da fase 2 §3 e §7.2). O fluxo já foi previsto na spec da fase 2 (§3, não-objetivos): "Esqueci minha senha" em `/entrar`, token de uso único por e-mail, resposta idêntica exista o e-mail ou não, tela de nova senha e encerramento de todas as sessões ao trocar.

## Objetivos

- Pedir o link por e-mail e definir nova senha por ele.
- Não revelar se um e-mail tem conta (nem pela resposta, nem pelo tempo, nem por 429).
- Trocar a senha encerra todas as sessões da conta.
- O aviso de cadastro repetido passa a apontar para a redefinição.

## Não-objetivos

- Trocar a senha estando logado (em "Minha conta"); fica para depois.
- Toasts de erro no front (fase 4).

## Anti-objetivos

- Virar canal de envio de e-mail para endereços arbitrários (e-mail sem conta não recebe nada).
- Qualquer custo novo: usa Resend e Neon já existentes.

## Abordagens

1. **Token em `email_tokens` com `purpose = 'reset_password'` (escolhida).** Reaproveita tabela, `generateToken`/`hashToken` e o modelo do `confirm`. Sem migração de esquema.
2. Tabela própria para tokens de redefinição: separação maior, mas duplica estrutura sem ganho.
3. Código numérico de 6 dígitos digitado na tela: exige limite de tentativas por código e não traz vantagem num app web com link.

## Design

### API (`apps/api/src/auth`)

- `POST /auth/forgot-password { email }` → sempre **202**.
  - Rate limit: `forgot:ip:{ip}` 5/hora com `hit` (429 pelo IP não revela conta).
  - Por e-mail: `forgot:email:{email}` 1/hora com `tryHit` (acima disso só não envia, sem 429).
  - Conta existente: cria token `reset_password` com validade de **1 hora** e envia o e-mail. **[decisão do Claude]**
  - E-mail sem conta: não envia nada. **[decisão do Claude]**
  - Toda resposta segurada até o mesmo piso do cadastro (`REGISTER_MIN_RESPONSE_MS`), para o tempo não revelar a conta.
  - Falha no envio vai para o log e não muda a resposta.
- `POST /auth/reset-password { token, password }` (senha com mínimo de 10 caracteres, como no cadastro).
  - Em transação: marca o token como usado (válido, não usado, não expirado, propósito `reset_password`); troca `password_hash`; marca o e-mail como confirmado se ainda não estava (**[decisão do Claude]**: abrir o link prova posse da caixa); apaga todas as sessões da conta e os demais tokens `reset_password` pendentes.
  - Depois, cria sessão nova e devolve `Me` com o cookie, como o `confirm`.
  - Token inválido/expirado → 400 `invalid_token`.
  - Rate limit por IP para conter tentativa de token por força bruta (ex.: `reset:ip:{ip}` 10 por 15 min). **[decisão do Claude]**
- Rotas sob as mesmas regras de CSRF (`Origin` permitido + JSON) e cabeçalho do CloudFront das demais.
- Tipos de requisição/resposta em `packages/contracts`, se as rotas existentes seguem esse padrão.

### E-mail (`apps/api/src/mail`)

- Novo template `password-reset-email.ts`, no formato do `accountExistsEmail` (assunto, HTML escapado e texto), com o link `{APP_BASE_URL}/redefinir-senha?token=...`, a validade de 1 hora e "se não foi você, ignore; sua senha não mudou".
- `Mailer` ganha `sendPasswordReset`; implementações Resend, arquivo e log.
- `accountExistsEmail` passa a oferecer o link para `/esqueci-senha` ("Esqueceu a senha? Redefina aqui").

### Web (`apps/web`)

- `/entrar`: link "Esqueci minha senha".
- `/esqueci-senha`: campo de e-mail; ao enviar, "Se houver uma conta com {e-mail}, enviamos um link válido por 1 hora."
- `/redefinir-senha?token=...`: campo de nova senha (mínimo 10); sucesso → entra e vai para a home (mesmo comportamento do `/confirmar`); token inválido/expirado → mensagem e link para `/esqueci-senha`.

### Camadas

Conforme o padrão local do projeto (controller + DTO `class-validator` → `AuthService` com Drizzle), o mesmo do `confirm`/`register`. Sem exceções.

### Testes

- Unitários do template de e-mail e da lógica de serviço.
- E2E da API no `auth.e2e.spec.ts`: resposta idêntica com e sem conta; token de uso único; token expirado; sessões antigas encerradas; login com a senha nova e não com a antiga; limite por e-mail silencioso.
- Componentes Next das duas telas e do link em `/entrar`.

## Riscos residuais aceitos

- Dois links de redefinição válidos ao mesmo tempo (pedidos em janelas de limite diferentes) usados em paralelo: os dois passam e vale a última senha. Quem consegue isso já controla a caixa de e-mail.
- Login com a senha antiga concorrendo com a redefinição (janela de ~100 ms): a sessão criada pelo login pode sobreviver. Fechar exigiria criar a sessão condicionada ao hash verificado no `login`.
- O piso de tempo não cobre um envio pelo Resend mais lento que o piso (só o ramo com conta envia e-mail): nesse caso o tempo revela que a conta existe, no máximo um envio por e-mail por hora e 5 pedidos por IP por hora, e o dono recebe o e-mail. Não enviar depois da resposta porque a Lambda congela o trabalho pendente.

## Fica com o construtor

Nomes de componentes e arquivos, textos exatos das telas (pt-BR, tom das telas atuais) e a organização dos testes.
