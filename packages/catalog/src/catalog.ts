import type { Film } from '@zerocast/contracts';

const CC_BY_3 = 'https://creativecommons.org/licenses/by/3.0/';

const films: readonly Film[] = [
  {
    slug: 'big-buck-bunny',
    title: 'Big Buck Bunny',
    synopsis:
      'Um coelho gigante e gentil vê sua tranquilidade interrompida por três roedores abusados e decide dar a eles uma lição. Curta de animação sem diálogos.',
    year: 2008,
    durationSeconds: 635,
    posterPath: 'catalog/big-buck-bunny/poster.jpg',
    masterPath: 'm/big-buck-bunny/master.m3u8',
    subtitles: [],
    license: {
      name: 'CC BY 3.0',
      url: CC_BY_3,
      credit: '(c) copyright 2008, Blender Foundation / www.bigbuckbunny.org',
    },
  },
  {
    slug: 'sintel',
    title: 'Sintel',
    synopsis:
      'Uma jovem guerreira parte em busca do dragão que ela criou e perdeu, atravessando terras perigosas. Curta de fantasia da Blender Foundation.',
    year: 2010,
    durationSeconds: 888,
    posterPath: 'catalog/sintel/poster.jpg',
    masterPath: 'm/sintel/master.m3u8',
    subtitles: [
      { lang: 'pt', label: 'Português', path: 'catalog/sintel/subs/pt.vtt', default: true },
      { lang: 'en', label: 'English', path: 'catalog/sintel/subs/en.vtt' },
    ],
    license: {
      name: 'CC BY 3.0',
      url: CC_BY_3,
      credit: '(c) copyright Blender Foundation / www.sintel.org',
    },
  },
  {
    slug: 'tears-of-steel',
    title: 'Tears of Steel',
    synopsis:
      'Em uma Amsterdã do futuro, um grupo de guerreiros e cientistas tenta salvar o mundo de robôs gigantes com uma experiência no passado. Curta de ficção científica com atores reais e efeitos visuais.',
    year: 2012,
    durationSeconds: 734,
    posterPath: 'catalog/tears-of-steel/poster.jpg',
    masterPath: 'm/tears-of-steel/master.m3u8',
    subtitles: [
      { lang: 'pt', label: 'Português', path: 'catalog/tears-of-steel/subs/pt.vtt', default: true },
      { lang: 'en', label: 'English', path: 'catalog/tears-of-steel/subs/en.vtt' },
    ],
    license: {
      name: 'CC BY 3.0',
      url: CC_BY_3,
      credit: '(CC) Blender Foundation / mango.blender.org',
    },
  },
];

export function listFilms(): Film[] {
  return [...films];
}

export function getFilm(slug: string): Film | undefined {
  return films.find((f) => f.slug === slug);
}
