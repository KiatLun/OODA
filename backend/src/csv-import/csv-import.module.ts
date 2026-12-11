import { Module } from '@nestjs/common'
import { CsvImportController } from './csv-import.controller'
import { CsvImportRepository } from './csv-import.repository'
import { CsvImportService } from './csv-import.service'

@Module({
  controllers: [CsvImportController],
  providers: [CsvImportService, CsvImportRepository],
})
export class CsvImportModule {}
