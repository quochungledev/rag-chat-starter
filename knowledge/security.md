# Data and security

## Encryption
All customer data is encrypted at rest with AES-256 and in transit with TLS 1.3. Encryption keys are rotated automatically and stored in a managed KMS.

## Compliance
A SOC 2 Type II report is available on request under NDA. We also maintain an internal incident response runbook and run quarterly restore tests.

## Model training
Acme Cloud does not train foundation models on customer documents. Customer content is isolated per workspace and deleted within 30 days after contract termination.

## Access control
Workspace roles are Admin, Editor, and Viewer. Team and Enterprise plans add role-based access control, audit logs, and session timeouts. Enterprise supports SCIM so access is revoked automatically when an employee leaves.

## Vulnerability management
We run dependency scanning on every build and an external penetration test at least once a year. Critical vulnerabilities are patched within 72 hours, and a summary is shared with Enterprise customers under NDA.

## Subprocessors
A current subprocessor list is published in the trust center. Customers are notified at least 30 days before a new subprocessor that handles personal data is added.

## Incident response
Security incidents are triaged within 15 minutes. Enterprise customers receive a written post-incident report within 5 business days, including root cause and follow-up actions.
