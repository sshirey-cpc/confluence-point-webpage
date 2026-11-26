# Confluence Point Consulting — Website

## Repository Context
- **Project:** CPC marketing website
- **Location:** `~/confluence-point-consulting/website/`
- **Domain:** confluencepointconsulting.com (with www redirect)
- **Hosting:** Cloud Run (nginx container) behind an external Application Load Balancer

## GCloud
- **Project:** `confluence-point-consulting`
- **Account:** `sshirey@confluencepointconsulting.com`
- **Python path needed:** `export CLOUDSDK_PYTHON="/c/Users/scott/AppData/Local/Google/Cloud SDK/google-cloud-sdk/platform/bundledpython/python.exe"`

## Deploy Commands
- **Cloud Function:** `cd ~/confluence-point-consulting/website/contact-function && gcloud functions deploy contact-form --gen2 --runtime=nodejs20 --region=us-central1 --trigger-http --allow-unauthenticated --entry-point=contactForm --source=. --project=confluence-point-consulting`
- **Frontend (Cloud Run):** `cd ~/confluence-point-consulting/website && gcloud run deploy cpc-website --source=. --region=us-central1 --port=8080 --project=confluence-point-consulting`

## Infrastructure
- **Cloud Run service:** `cpc-website` (us-central1), ingress restricted to internal + cloud load balancing
- **Rebuilt 2026-11-25** after the billing account closed and the old LB + IP (136.110.193.238) were lost.
- **Static IP:** `cpc-lb-ip` → `136.82.65.101`
- **NEG:** `cpc-website-neg` (serverless, us-central1) → **Backend Service:** `cpc-website-backend`
- **URL maps:** `cpc-website-urlmap` (www → apex 301) + `cpc-http-redirect` (http → https)
- **Proxies / rules:** `cpc-https-proxy` + `cpc-https-rule` (443), `cpc-http-proxy` + `cpc-http-rule` (80)
- **SSL Certs:** `confluence-apex-cert` + `confluence-www-cert` (Google-managed)
- **DNS:** Squarespace Domains (A records `@` and `www` → 136.82.65.101). MX → Google Workspace.
- **gcloud default account is LMRF** — always pass `--account=sshirey@confluencepointconsulting.com`.

## Backend Services
- Firestore: `contact-submissions` collection
- BigQuery: `contact_forms.submissions`
- Gmail API via domain-wide delegation (service account key in `contact-function/service-account-key.json`, gitignored)
- Cloud Function endpoint: `https://us-central1-confluence-point-consulting.cloudfunctions.net/contact-form`

## GitHub
- Repo: `git@github.com:sshirey-cpc/confluence-point-webpage.git`
- SSH auth working for `sshirey-cpc`

## IMPORTANT: Project Separation
- CPC project is `confluence-point-consulting` — NOT `balmy-limiter-491013-a8` (that is LMRF)
- Static IP is `136.82.65.101` — NOT `34.36.117.211` (that is LMRF)
- Do NOT touch `lmrf-website` service or `balmy-limiter-491013-a8` project during CPC work

---
**Last Updated:** 2026-03-25
