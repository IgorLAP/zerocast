import Link from 'next/link';
import type { Film } from '@zerocast/contracts';
import { mediaUrl } from '../lib/media-url';
import styles from './film-card.module.css';

// <img> simples (não next/image): a mídia vive em outro host (R2/CDN) e o otimizador exigiria configuração remota e custo.
export function FilmCard({ film }: { film: Film }) {
  return (
    <Link className={styles.card} aria-label={film.title} href={`/filmes/${film.slug}`}>
      <img
        className={styles.poster}
        src={mediaUrl(film.posterPath)}
        alt={`Pôster de ${film.title}`}
        width={1280}
        height={720}
        loading="lazy"
      />
      <span className={styles.title}>{film.title}</span>
    </Link>
  );
}
