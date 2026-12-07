import Link from 'next/link';

export default function NotFound() {
  return (
    <>
      <h1>Filme não encontrado</h1>
      <p>
        <Link href="/">Voltar ao catálogo</Link>
      </p>
    </>
  );
}
