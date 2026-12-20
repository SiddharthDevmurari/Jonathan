# Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

> **Status:** applied for; releases are **not signed yet**. Until they are, Windows SmartScreen shows a warning on the installer. This page will say so when signing starts.

## What gets signed

Only the Windows installer and portable `.exe` that GitHub Actions builds from this repository ([release workflow](.github/workflows/release.yml)), from a version tag on `main`. Nothing built on a personal computer is signed.

## Team roles

| Role | Who |
|---|---|
| Committers and reviewers | [Siddharth Devmurari](https://github.com/SiddharthDevmurari) |
| Approvers | [Siddharth Devmurari](https://github.com/SiddharthDevmurari) |

Changes from other people come in through pull requests and are reviewed by a team member before they are merged. Every signing request is approved by hand. All team members use multi-factor authentication for GitHub and SignPath.

## Privacy policy

This program will not transfer any information to other networked systems unless specifically requested by the user or the person installing or operating it.

In practice: Jonathan sends screenshots, your request and (when you use voice) your recording only to the AI service you choose and give a key for, only while doing a task you asked for. It has no telemetry. Details, and links to each AI service's own privacy policy: [PRIVACY.md](PRIVACY.md).
