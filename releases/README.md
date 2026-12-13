# Rollback builds

Each file here is the exact page published to the hosted Claude artifact for that version.

To roll back the hosted app, republish the file for the last good version to the same artifact URL
(the Artifact tool, `file_path` = this file, `url` = https://claude.ai/artifact/VSN1tMZisw5ih7DohH2BYK),
with `kkm-immunisation-schedule.webp` alongside it as a published file.
The matching source is the release commit ("v1.17.1: …" in the branch history); local tags may also exist.

The data format is unchanged between 1.17.1 and 1.18.0, so rolling back never needs a data migration.
