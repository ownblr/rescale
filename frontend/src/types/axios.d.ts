import 'axios'

declare module 'axios' {
  export interface AxiosError {
    apiError?: {
      code: string
      message: string
      details?: Record<string, unknown>
    }
  }

  export interface InternalAxiosRequestConfig {
    _sessionRetried?: boolean
  }
}
