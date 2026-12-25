/** Lỗi từ API kèm mã HTTP, để nơi gọi phân biệt "bị từ chối" với "không kết nối được". */
export class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "HttpError";
  }
}
