# B1 backup file

**B1 Backup** in B1 Transfer writes one `.sqlite` file. It is an ordinary SQLite database, so any SQLite tool can open it. B1 Transfer reads it back into any B1 church, on the same server or another one.

The file is **not encrypted**. It holds contact details, giving, and any confidential notes the exporter could read. Store it like the church's financial records.

## Why not the server's own church file

A self-hosted B1 server also keeps each church in a SQLite file, but that file is for the server operator's `backup` and `restore` commands, not for download:

- It holds payment gateway, texting, storage and webhook credentials, other people's private messages, notification device tokens and the audit log. No B1 role is allowed to see all of that.
- Its tables change with each server release, and a server accepts only the exact version it expects.
- Its record IDs belong to that server, and logins and photos are stored elsewhere. It cannot be loaded into another church.

This backup contains only what the signed-in person may read, has its own version number, and leaves credentials out.

## Identity and version

| Pragma | Value |
| --- | --- |
| `application_id` | `0x42315446` ("B1TF") |
| `user_version` | `2`, the format version |

Version 2 added the `images` table. Version 1 files still load.

B1 Transfer refuses a file with a higher version, a different application id, missing pages, failed `quick_check` or row counts that differ from `meta.counts`. SQLite has no checksum for cell contents, so a changed character inside a text value is not detected. Raise the version whenever a table or column changes, and keep reading the older ones.

## Tables

IDs are text and are only meaningful inside the file. Columns ending in `Id` point at the `id` of the matching table. Booleans are 0 or 1. Dates are `YYYY-MM-DD`, times are ISO 8601 in UTC, and `labels`, `choices`, `showIf`, `rules`, `actions` and `conditions` are JSON. A missing value is NULL.

| Table | Columns |
| --- | --- |
| `meta` | `key`, `value` |
| `omissions` | `description` |
| `campuses` | `id`, `name`, `address1`, `address2`, `city`, `state`, `zip`, `timezone`, `website` |
| `services` | `id`, `campusId`, `name` |
| `serviceTimes` | `id`, `serviceId`, `name`, `dayOfWeek`, `startTime`, `endTime`, `checkinOpenMinutes`, `checkinCloseMinutes` |
| `households` | `id`, `name` |
| `people` | `id`, `householdId`, `householdRole`, `campusId`, `displayName`, `firstName`, `middleName`, `lastName`, `nickName`, `prefix`, `suffix`, `birthDate`, `anniversary`, `gender`, `maritalStatus`, `membershipStatus`, `grade`, `school`, `donorNumber`, `nametagNotes`, `optedOut`, `disablePrivateMessages`, `email`, `homePhone`, `mobilePhone`, `workPhone`, `address1`, `address2`, `city`, `state`, `zip` |
| `personFields` | `id`, `name`, `fieldType`, `choices`, `sort` |
| `personFieldValues` | `personId`, `fieldName`, `value` |
| `householdPickupPeople` | `id`, `householdId`, `personId`, `name`, `relationship`, `status`, `notes`, `photoUrl` |
| `notes` | `id`, `personId`, `threadId`, `confidential`, `author`, `timeSent`, `content` |
| `groups` | `id`, `campusId`, `categoryName`, `name`, `about`, `photoUrl`, `slug`, `tags`, `labels`, `meetingTime`, `meetingLocation`, `joinPolicy`, `trackAttendance`, `attendanceReminders`, `parentPickup`, `printNametag`, `discussionsEnabled`, `announcementsEnabled`, `archived`, `publicRoster`, `confidential`, `minAgeMonths`, `maxAgeMonths`, `minGrade`, `maxGrade`, `capacity`, `guestCapacity`, `checkinClosed`, `volunteerRatio`, `minVolunteers` |
| `groupServiceTimes` | `groupId`, `serviceTimeId` |
| `groupMembers` | `groupId`, `personId`, `leader` |
| `sessions` | `id`, `groupId`, `serviceTimeId`, `sessionDate`, `notes` |
| `visits` | `id`, `personId`, `serviceId`, `groupId`, `visitDate`, `checkinTime`, `checkinType` |
| `visitSessions` | `visitId`, `sessionId` |
| `funds` | `id`, `name`, `description`, `taxDeductible`, `visible` |
| `donationBatches` | `id`, `name`, `batchDate` |
| `donations` | `id`, `batchId`, `personId`, `donationDate`, `amount`, `currency`, `method`, `methodDetails`, `notes`, `memo`, `status`, `transactionId` |
| `fundDonations` | `donationId`, `fundId`, `amount` |
| `campaigns` | `id`, `fundId`, `name`, `description`, `goalAmount`, `startDate`, `endDate`, `showPublic`, `allowSelfPledge` |
| `pledges` | `id`, `campaignId`, `personId`, `amount` |
| `recurringGifts` | `id`, `personId`, `provider`, `customerId`, `currency` |
| `recurringGiftFunds` | `recurringGiftId`, `fundId`, `amount` |
| `forms` | `id`, `groupId`, `name`, `contentType`, `description`, `restricted`, `accessStartTime`, `accessEndTime`, `archived`, `thankYouMessage`, `displayMode`, `autoCreatePerson`, `followUpSubject`, `followUpBody`, `photoUrl` |
| `questions` | `id`, `formId`, `parentId`, `title`, `description`, `fieldType`, `placeholder`, `sort`, `required`, `choices`, `showIf` |
| `formSubmissions` | `id`, `formId`, `contentType`, `contentId`, `submissionDate` |
| `answers` | `formSubmissionId`, `questionId`, `value` |
| `lists` | `id`, `name`, `category`, `scope`, `householdInclusion`, `autoRefresh`, `notifyOnChange`, `rules`, `actions`, `conditions` |
| `photos` | `personId`, `contentType`, `data` |
| `images` | `recordType`, `recordId`, `contentType`, `data` |

Notes on some tables:

- `meta` has the keys `format`, `created`, `church` and `counts`, a JSON object of rows per table.
- `omissions` lists, in words, what the exporter had no permission to read. The import shows it again.
- `notes.threadId` groups one conversation. An import cannot set the author or date of a note, so B1 Transfer puts them on the first line of the text.
- `recurringGifts` and `recurringGiftFunds` are a reference copy and are never imported. `id` and `customerId` are the payment provider's own ids. B1 does not store how often a gift repeats; look that up at the provider. Creating one in B1 means changing a live schedule at the provider, so donors must set up their gift again on the new church's giving page.
- `photos.data` is a person's photo and `contentType` its real type, such as `image/png` or `image/jpeg`.
- `images` holds the pictures of groups, pickup contacts and forms that the church's own server stored. `recordType` is `group`, `pickupContact` or `form`, and `recordId` is that record's `id`. An import uploads them to the new church's gallery. `photoUrl` keeps the old address, and is the only copy of a picture linked from another website.

## Not in the file

Logins, roles and permissions, saved payment methods, gateway settings, church settings, messages between people, plans, serving schedules, tasks, website pages, calendars, uploaded files, archived groups and forms, and private lists made by other people.
