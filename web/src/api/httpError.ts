/** HTTP error shared by the players and coach clients so neither pulls the other into the entry chunk. */
export class CoachApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'CoachApiError'
  }
}
