import '@servicenow/sdk/global'
import { ScheduledScript } from '@servicenow/sdk/core'
import { pollInbox } from '../../server/cheque/folderIngestService'

/**
 * Every 2 minutes: take the NEW cheque files from the inbox folder (via the
 * OCR service) and process them as one batch. Switch off with the system
 * property x_2093808_cts_appl.ocr.inbox.enabled = false.
 */
ScheduledScript({
    $id: Now.ID['sched_inbox_poll'],
    name: 'CTS Inbox Folder Poll',
    active: true,
    frequency: 'periodically',
    executionInterval: { minutes: 2 },
    script: pollInbox,
})
