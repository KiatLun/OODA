/** One reason an upload was rejected, pointing at the file and line where possible. */
export interface ImportError {
  file: string
  /** The line in the file, counting the header as line 1. Absent for file-level errors. */
  line?: number
  message: string
}
