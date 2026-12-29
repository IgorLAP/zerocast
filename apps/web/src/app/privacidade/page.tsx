import type { Metadata } from 'next';
import { PageTitle } from '../../components/page-title';

export const metadata: Metadata = { title: 'Política de privacidade' };

export default function PrivacyPage() {
  return (
    <article className="zc-narrow prose">
      <PageTitle>Política de privacidade</PageTitle>
      <p>
        O zerocast é um projeto de portfólio, sem fins comerciais. Esta página explica, de forma
        curta, o que é guardado quando você cria uma conta.
      </p>

      <h2>Dados que guardamos</h2>
      <ul>
        <li>seu e-mail;</li>
        <li>o hash da senha (a senha em si nunca é guardada);</li>
        <li>seu progresso nos filmes e a sua lista;</li>
        <li>
          um resumo criptográfico (hash) do seu e-mail e do seu IP, válido por 1 hora e apagado
          depois disso na limpeza automática, usado só para limitar tentativas de cadastro e login.
        </li>
      </ul>

      <h2>Para que usamos</h2>
      <p>
        Apenas para criar e manter a sua conta, confirmar o seu e-mail, retomar de onde você parou e
        lembrar a sua lista. Não compartilhamos seus dados com terceiros, além dos operadores de
        infraestrutura abaixo.
      </p>

      <h2>Operadores de infraestrutura</h2>
      <ul>
        <li>AWS (execução da API);</li>
        <li>Neon (banco de dados);</li>
        <li>Resend (envio de e-mails);</li>
        <li>Vercel (hospedagem do site);</li>
        <li>Cloudflare (entrega de vídeo e DNS).</li>
      </ul>

      <h2>Como excluir seus dados</h2>
      <p>
        Entre na página &ldquo;Minha conta&rdquo; e use &ldquo;Excluir minha conta&rdquo;. A conta e
        tudo ligado a ela são apagados.
      </p>

      <h2>Contato</h2>
      <p>
        Dúvidas ou pedidos sobre seus dados: abra uma issue no{' '}
        <a href="https://github.com/IgorLAP/zerocast">GitHub do projeto</a>.
      </p>
    </article>
  );
}
