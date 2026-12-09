/** Caminhos são relativos à URL base de mídia (ex.: `m/sintel/master.m3u8`). */
export interface SubtitleTrack {
  lang: string;
  label: string;
  path: string;
  default?: boolean;
}

export interface FilmLicense {
  name: string;
  url: string;
  credit: string;
}

export interface Film {
  slug: string;
  title: string;
  synopsis: string;
  year: number;
  durationSeconds: number;
  posterPath: string;
  masterPath: string;
  subtitles: SubtitleTrack[];
  license: FilmLicense;
}

export type CreateFilmRequest = Film;

export type UpdateFilmRequest = Partial<Omit<Film, 'slug'>>;
