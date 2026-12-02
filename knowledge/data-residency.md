# Data residency

## Available regions
Customers can choose US, EU, or Singapore as their primary data region. The region is selected when the workspace is created and cannot be changed in place.

## Backups
Backups stay in the selected region. Backup retention is 30 days for Pro and Team and 90 days for Enterprise. Restores are tested quarterly.

## Support access
Support access is logged and requires an approved break-glass request for production workspaces. Break-glass access expires automatically after 8 hours.

## Moving between regions
To move a workspace to another region, export the workspace and create a new one in the target region. Enterprise customers can request a guided migration, which is scheduled during onboarding.

## Cross-region features
Search indexes and embeddings are stored in the primary region. Optional cross-region read replicas are available on Enterprise and are documented in the contract.
