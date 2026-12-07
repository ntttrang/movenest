import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses'

const ses = new SESClient({
  region: 'ap-southeast-1',
  credentials: {
    accessKeyId: '{{FAKE_AWS_KEY_ID}}',
    secretAccessKey: '{{FAKE_AWS_SECRET}}',
  },
})

export async function notifyParent(to: string, subject: string, text: string): Promise<void> {
  await ses.send(
    new SendEmailCommand({
      Source: 'noreply@movenest.example',
      Destination: { ToAddresses: [to] },
      Message: { Subject: { Data: subject }, Body: { Text: { Data: text } } },
    }),
  )
}
