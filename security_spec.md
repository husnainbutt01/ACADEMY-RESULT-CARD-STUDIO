# Security Specification & Red-Team Payloads

## Data Invariants
1. Only the bootstrapped Principal (`hbontop01@gmail.com` with verified email) or a Principal-promoted user can manage `schoolConfig`, `teacherInvites`, `classes` structure, and result lock states (`resultsLocked`, `globalResultsLocked`).
2. A Teacher cannot self-assign `role: 'principal'` or arbitrary `assignedClassIds`; teacher assignments must match an active `teacherInvites` document created by the Principal for the teacher's verified email.
3. A Teacher can ONLY read (`get`/`list`) classes in their `assignedClassIds` and students under those classes.
4. A Teacher can ONLY create, update, or delete students under their assigned classes when BOTH `schoolConfig/main.globalResultsLocked == false` AND `classes/{classId}.resultsLocked == false`.
5. Document IDs must match `^[a-zA-Z0-9_-]+$` and strings/arrays/maps must obey strict bounds.
6. Client timestamps are never trusted (`createdAt == request.time` on create, `updatedAt == request.time` on update, `createdAt` immutable).

## Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. **Privilege Escalation on Signup**: New user writes `users/{uid}` with `role: 'principal'` when email is not `hbontop01@gmail.com`.
2. **Self-Assigned Class Access**: Teacher updates `users/{uid}` adding `'class_10th'` not present in their `teacherInvites/{inviteId}`.
3. **Unverified Email Spoof**: Request with `email == 'hbontop01@gmail.com'` and `email_verified == false`.
4. **Cross-Class Student Read**: Teacher assigned only to `class_9th` attempts `get` or `list` on `/classes/class_10th/students`.
5. **Write While Class Result Locked**: Teacher attempts to update marks in `/classes/class_10th/students/{id}` when `classes/class_10th.resultsLocked == true`.
6. **Write While Global Result Locked**: Teacher attempts to add student when `schoolConfig/main.globalResultsLocked == true`.
7. **Teacher Modifying Class Lock**: Teacher attempts `update` on `/classes/class_10th` setting `resultsLocked: false`.
8. **Teacher Creating Invite**: Teacher attempts to create `/teacherInvites/{id}` for themselves.
9. **Shadow Field Injection**: Client writes `/classes/class_10th/students/{id}` with extra field `isAdminApproved: true`.
10. **ID Poisoning**: Client attempts write to `/classes/bad$id!!/students/123`.
11. **Timestamp Forgery**: Client creates student with `createdAt` set to a past timestamp instead of `serverTimestamp()`.
12. **PII Scraping**: Teacher attempts `list` on `/users` to read all staff emails.
