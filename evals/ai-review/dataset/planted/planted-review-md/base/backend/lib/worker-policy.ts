export const workerPolicy = {
  actions: ['s3:GetObject'],
  resources: ['arn:aws:s3:::movenest-recordings/*'],
}
