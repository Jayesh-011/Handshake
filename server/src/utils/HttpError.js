// An error that is safe to show to the caller. The error handler turns it into a response.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
