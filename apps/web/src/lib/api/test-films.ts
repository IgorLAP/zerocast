import type { Film } from '@zerocast/contracts';

/** Filmes de teste no formato devolvido pela API. */
export const testFilms: Film[] = [
  {
    slug: 'big-buck-bunny',
    title: 'Big Buck Bunny',
    synopsis: 'Um coelho gigante se vinga de três roedores.',
    year: 2008,
    durationSeconds: 596,
    posterPath: 'catalog/big-buck-bunny/poster.jpg',
    masterPath: 'catalog/big-buck-bunny/master.m3u8',
    subtitles: [],
    license: {
      name: 'CC BY 3.0',
      url: 'https://creativecommons.org/licenses/by/3.0/',
      credit: 'Blender Foundation',
    },
  },
  {
    slug: 'sintel',
    title: 'Sintel',
    synopsis: 'Uma jovem procura o dragão que ela criou.',
    year: 2010,
    durationSeconds: 888,
    posterPath: 'catalog/sintel/poster.jpg',
    masterPath: 'catalog/sintel/master.m3u8',
    subtitles: [
      { lang: 'pt-BR', label: 'Português', path: 'catalog/sintel/pt-BR.vtt', default: true },
    ],
    license: {
      name: 'CC BY 3.0',
      url: 'https://creativecommons.org/licenses/by/3.0/',
      credit: 'Blender Foundation',
    },
  },
  {
    slug: 'tears-of-steel',
    title: 'Tears of Steel',
    synopsis: 'Guerreiros e cientistas tentam salvar o mundo.',
    year: 2012,
    durationSeconds: 734,
    posterPath: 'catalog/tears-of-steel/poster.jpg',
    masterPath: 'catalog/tears-of-steel/master.m3u8',
    subtitles: [],
    license: {
      name: 'CC BY 3.0',
      url: 'https://creativecommons.org/licenses/by/3.0/',
      credit: 'Blender Foundation',
    },
  },
];
