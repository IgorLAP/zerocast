import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { FilmLicenseDto, SubtitleTrackDto } from './create-film.dto.js';

/** Todos os campos opcionais; `slug` não é aceito (o `ValidationPipe` rejeita campos extras). */
export class UpdateFilmDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(5000) synopsis?: string;
  @IsOptional() @IsInt() @Min(1888) @Max(2200) year?: number;
  @IsOptional() @IsInt() @Min(1) @Max(86_400) durationSeconds?: number;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(300) posterPath?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(300) masterPath?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SubtitleTrackDto)
  subtitles?: SubtitleTrackDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => FilmLicenseDto)
  license?: FilmLicenseDto;
}
