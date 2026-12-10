# 0012. Demonstração do pipeline no lugar do upload aberto

Status: aceita (fase 2)

## Contexto

A ideia original do Igor era um streaming, não um "YouTube aberto". O upload por qualquer usuário cadastrado (spec geral, seção 3.4) foi avaliado como excesso de engenharia e risco: captcha, cotas por conta, expiração, moderação, responsabilidade por conteúdo de terceiros no domínio e a chance de um estranho esgotar a cota gratuita (spec da fase 2, seção 1).

## Decisão

- **Saem:** upload de arquivos por usuários, limites de tamanho e duração, cota por conta, expiração de 7 dias, aprovação de vídeos de usuários e captcha no upload.
- **Fica:** o pipeline de conversão (SQS, Lambda com FFmpeg, R2), usado pelo **admin** para adicionar filmes ao catálogo.
- **Entra na fase 3:** o botão "Ver o pipeline em ação" para o usuário logado e com e-mail confirmado. Ele escolhe um clipe curto já armazenado no R2 (recortado dos filmes da Blender), dispara a conversão e acompanha o status até tocar o resultado, com uma conversão por vez por conta, cota global diária e apagamento automático do resultado.
- As contas passam a servir a "continuar assistindo" e "minha lista" (fase 2), à demonstração do pipeline (fase 3) e ao modo admin demonstração (fase 4). Os três papéis (`user`, `demo_admin`, `admin`) já existem no modelo e nos guards da API, e a escrita administrativa rejeita `demo_admin` com 403.

## Consequências

- O recrutador vê o pipeline ao vivo sem depender de o Igor estar online e sem conteúdo de terceiros.
- Sem upload aberto, não há moderação nem captcha a manter, e a cota do R2 fica protegida.
- As seções da spec geral afetadas (2, 3.1, 3.4, 3.5, 4.3 e 7) passam a ser lidas à luz do novo rumo; a nova ordem das fases está na seção 1 da spec da fase 2.
