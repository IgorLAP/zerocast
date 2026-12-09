import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export class SubtitleTrackDto {
  @IsString() @MinLength(2) @MaxLength(16) lang!: string;
  @IsString() @MinLength(1) @MaxLength(80) label!: string;
  @IsString() @MinLength(1) @MaxLength(300) path!: string;
  @IsOptional() @IsBoolean() default?: boolean;
}

export class FilmLicenseDto {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsUrl({ require_protocol: true, protocols: ['http', 'https'] }) @MaxLength(500) url!: string;
  @IsString() @MinLength(1) @MaxLength(300) credit!: string;
}

export class CreateFilmDto {
  @IsString() @MaxLength(100) @Matches(SLUG_PATTERN) slug!: string;
  @IsString() @MinLength(1) @MaxLength(200) title!: string;
  @IsString() @MinLength(1) @MaxLength(5000) synopsis!: string;
  @IsInt() @Min(1888) @Max(2200) year!: number;
  @IsInt() @Min(1) @Max(86_400) durationSeconds!: number;
  @IsString() @MinLength(1) @MaxLength(300) posterPath!: string;
  @IsString() @MinLength(1) @MaxLength(300) masterPath!: string;

  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => SubtitleTrackDto)
  subtitles!: SubtitleTrackDto[];

  @ValidateNested()
  @Type(() => FilmLicenseDto)
  license!: FilmLicenseDto;
}
