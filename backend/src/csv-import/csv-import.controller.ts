import { Controller, HttpCode, Post, UploadedFiles, UseInterceptors } from '@nestjs/common'
import { FileFieldsInterceptor } from '@nestjs/platform-express'
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConsumes,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger'
import { CSV_FILES } from './csv-files'
import { CsvImportService, CsvUploads } from './csv-import.service'
import { ImportSummaryDto } from './dto/import-summary.dto'

/** Per file. Large enough for tens of thousands of rows. */
const MAX_FILE_BYTES = 10 * 1024 * 1024

@ApiTags('CSV import')
@Controller('imports/csv')
export class CsvImportController {
  constructor(private readonly csvImport: CsvImportService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({
    summary: 'Import Entities, Capabilities, superiors and Entity Capabilities from CSV files',
    description:
      'Upload any of the four files together; they are imported in a fixed order in one transaction, ' +
      'so rows can refer to IDs added by the same upload. ' +
      'Adds new rows and updates existing ones by ID. The only thing ever removed is a superior ' +
      'replaced by a new one. ' +
      'If any row is invalid, nothing is written and every error is listed with its line number.',
  })
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: Object.fromEntries(
        CSV_FILES.map((file) => [
          file.field,
          {
            type: 'string',
            format: 'binary',
            description: `${file.fileName}: ${file.columns.join(',')}`,
          },
        ])
      ),
    },
  })
  @ApiOkResponse({ type: ImportSummaryDto })
  @ApiBadRequestResponse({ description: 'No file uploaded, or a file has invalid rows' })
  @UseInterceptors(
    FileFieldsInterceptor(
      CSV_FILES.map((file) => ({ name: file.field, maxCount: 1 })),
      { limits: { fileSize: MAX_FILE_BYTES } }
    )
  )
  upload(@UploadedFiles() files: Record<string, Express.Multer.File[]> = {}) {
    const uploads: CsvUploads = Object.fromEntries(
      Object.entries(files).map(([field, [file]]) => [field, file.buffer])
    )
    return this.csvImport.import(uploads)
  }
}
