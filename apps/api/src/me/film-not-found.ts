import { HttpException, HttpStatus } from '@nestjs/common';

export const filmNotFound = () =>
  new HttpException({ code: 'not_found', message: 'Filme não encontrado.' }, HttpStatus.NOT_FOUND);
