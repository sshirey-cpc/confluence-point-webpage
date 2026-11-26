# Confluence Point Consulting — Website Deployment Documentation

**Domain:** confluencepointconsulting.com | GCP Cloud Run + Load Balancer
**Last Updated:** March 25, 2026

---

## 1. Infrastructure Overview

Confluence Point Consulting is a single-page static marketing website built from scratch in early 2026. Designed and built in Claude, then handed to Claude Code for GCP deployment.

### Site Structure

```
~/confluence-point-consulting/website/
├── index.html              # Single-page site
├── css/styles.css          # Stylesheet
├── js/main.js              # JavaScript
├── logo-light.png          # Logo (light background)
├── logo-transparent.png    # Logo (transparent background)
├── robots.txt              # SEO — allows all crawlers
├── sitemap.xml             # SEO — single URL, monthly update
├── Dockerfile              # nginx:alpine container, serves on port 8080
├── nginx.conf              # Gzip, 7-day asset cache, security headers, SPA fallback
├── contact-function/       # Cloud Function for contact form
│   ├── index.js            # Handler: Firestore + BigQuery + Gmail auto-reply
│   ├── package.json        # Deps: functions-framework, firestore, bigquery, googleapis
│   ├── package-lock.json
│   └── service-account-key.json  # SENSITIVE — gitignored, do not commit
├── .gitignore              # Ignores keys, .env, node_modules, service accounts
├── .dockerignore
└── CLAUDE.md               # Claude Code project instructions
```

### Key Design Decisions

- Static site — no CMS, no database, no backend
- Contact form handled by a Cloud Function in the same GCP project
- Hosted on Cloud Run (nginx container) behind an external Application Load Balancer
- Cloud Run ingress restricted to LB only (`internal-and-cloud-load-balancing`)
- IAM invoker disabled on Cloud Run (`invoker-iam-disabled: true`) to bypass org policy constraint
- HTTP automatically redirects to HTTPS (301 to `https://www.confluencepointconsulting.com`)

---

## 2. Important: Project Separation

CPC and LMRF are in **completely separate GCP projects**. Never mix them.

| | CPC | LMRF |
|---|---|---|
| **Project** | `confluence-point-consulting` | `balmy-limiter-491013-a8` |
| **Account** | `sshirey@confluencepointconsulting.com` | `info@lowermsfoundation.org` |
| **Static IP** | `136.110.193.238` | `34.36.117.211` |
| **Domain** | `confluencepointconsulting.com` | `lowermsfoundation.org` |
| **Cloud Run** | `cpc-website` | `lmrf-website` |

These are two completely different organizations, projects, and accounts. There is no shared infrastructure between them.

### Migration History

During the LMRF migration on March 25, 2026, CPC resources were accidentally deployed into the LMRF project. This was corrected the same day — all CPC resources were migrated back to the `confluence-point-consulting` project and CPC resources were removed from the LMRF project.

---

## 3. GCP Project Details

| Item | Value |
|---|---|
| **GCP Project ID** | `confluence-point-consulting` |
| **Project Number** | `824445909534` |
| **Project Name** | `Confluence Point Consulting` |
| **Region** | `us-central1` |
| **Account** | `sshirey@confluencepointconsulting.com` |

### Cloud Run Services in This Project

| Service | Purpose |
|---|---|
| `cpc-website` | Marketing website (nginx container) |
| `contact-form` | Contact form handler (Gen 2 Cloud Function) |
| `grow-dashboard` | GROW dashboard |
| `kipp-nyc-dashboard` | KIPP NYC dashboard |

### cpc-website Cloud Run Details

| Item | Value |
|---|---|
| **Port** | 8080 |
| **Ingress** | `internal-and-cloud-load-balancing` |
| **IAM Invoker** | Disabled (`run.googleapis.com/invoker-iam-disabled: true`) |
| **Container** | `nginx:alpine` serving static files |
| **Artifact Registry** | `us-central1-docker.pkg.dev/confluence-point-consulting/cloud-run-source-deploy/cpc-website` |

### Load Balancer Stack

| Resource | Name | Details |
|---|---|---|
| **Static IP** | `confluence-site-ip` | `136.110.193.238` |
| **Serverless NEG** | `cpc-website-neg` | us-central1, points to `cpc-website` Cloud Run |
| **Backend Service** | `cpc-website-backend` | Global, HTTP, routes to NEG |
| **URL Map (HTTPS)** | `confluence-site-lb` | Default service: `cpc-website-backend` |
| **URL Map (HTTP)** | `confluence-site-http-redirect` | 301 redirect to `https://www.confluencepointconsulting.com` |
| **HTTP Proxy** | `confluence-site-http-proxy` | Routes port 80 → redirect |
| **HTTPS Proxy** | `confluence-site-https-proxy` | Routes port 443 → site |
| **HTTP Forwarding Rule** | `confluence-site-http-rule` | `136.110.193.238:80` |
| **HTTPS Forwarding Rule** | `confluence-site-https-rule` | `136.110.193.238:443` |

### SSL Certificates

| Cert Name | Status | Domain |
|---|---|---|
| `confluence-apex-cert` | ACTIVE | `confluencepointconsulting.com` |
| `confluence-www-cert` | ACTIVE | `www.confluencepointconsulting.com` |

---

## 4. Current Status

| Item | Status |
|---|---|
| **Site** | Live at `https://confluencepointconsulting.com` |
| **HTTPS** | Active — Google-managed certs for apex and www |
| **HTTP** | 301 redirect to HTTPS |
| **DNS** | Pointed to `136.110.193.238` via Squarespace |
| **Contact Form** | Active at `https://us-central1-confluence-point-consulting.cloudfunctions.net/contact-form` |
| **Project Separation** | Complete — no CPC resources in LMRF project |

---

## 5. DNS Records (Squarespace)

DNS is managed in **Squarespace** for `confluencepointconsulting.com`.

| Record Type | Host | Value |
|---|---|---|
| A | `@` | `136.110.193.238` |
| A | `www` | `136.110.193.238` |

---

## 6. Contact Form

The contact form is a Gen 2 Cloud Function in this same project.

| Item | Value |
|---|---|
| **Function Name** | `contact-form` |
| **Runtime** | Node.js 20 |
| **Trigger** | HTTP |
| **Endpoint** | `https://us-central1-confluence-point-consulting.cloudfunctions.net/contact-form` |

### Backend Services

- **Firestore:** `contact-submissions` collection
- **BigQuery:** `contact_forms.submissions` table
- **Gmail API:** Domain-wide delegation via service account for branded auto-reply
- **Service Account Key:** `contact-function/service-account-key.json` (gitignored — NEVER commit)

### Deploy the Contact Form

```bash
export CLOUDSDK_PYTHON="/c/Users/scott/AppData/Local/Google/Cloud SDK/google-cloud-sdk/platform/bundledpython/python.exe"

cd ~/confluence-point-consulting/website/contact-function
gcloud functions deploy contact-form \
  --gen2 \
  --runtime=nodejs20 \
  --region=us-central1 \
  --trigger-http \
  --allow-unauthenticated \
  --entry-point=contactForm \
  --source=. \
  --project=confluence-point-consulting
```

---

## 7. Redeployment Guide

### Authenticate

```bash
CLOUDSDK_PYTHON="C:/Users/scott/AppData/Local/Programs/Python/Python312-arm64/python.exe" gcloud auth login sshirey@confluencepointconsulting.com
```

### Set Project

```bash
gcloud config set project confluence-point-consulting
```

### Set the Python Path (required every session for non-interactive commands)

```bash
export CLOUDSDK_PYTHON="/c/Users/scott/AppData/Local/Google/Cloud SDK/google-cloud-sdk/platform/bundledpython/python.exe"
```

### Rebuild and Redeploy

```bash
cd ~/confluence-point-consulting/website
gcloud run deploy cpc-website \
  --source=. \
  --region=us-central1 \
  --port=8080 \
  --project=confluence-point-consulting
```

### Invalidate CDN Cache

```bash
gcloud compute url-maps invalidate-cdn-cache confluence-site-lb \
  --path='/*' --global --project=confluence-point-consulting
```

### Push to GitHub

```bash
cd ~/confluence-point-consulting/website
git add -A
git commit -m "Description of changes"
git push origin main
```

**GitHub repo:** `git@github.com:sshirey-cpc/confluence-point-webpage.git`

### Check SSL Certificate Status

```bash
gcloud compute ssl-certificates describe confluence-apex-cert \
  --global --project=confluence-point-consulting --format="yaml(managed)"
gcloud compute ssl-certificates describe confluence-www-cert \
  --global --project=confluence-point-consulting --format="yaml(managed)"
```

### Verify Site is Responding

```bash
curl -s -o /dev/null -w "HTTP %{http_code}" https://confluencepointconsulting.com/
curl -s -o /dev/null -w "HTTP %{http_code}" https://www.confluencepointconsulting.com/
```

---

## 8. Key Technical Notes for Claude Code

- CPC project is `confluence-point-consulting` — **NOT** `balmy-limiter-491013-a8` (that is LMRF)
- Static IP is `136.110.193.238` — **NOT** `34.36.117.211` (that is LMRF)
- Org policy blocks `allUsers` — use Cloud Run + Load Balancer with `invoker-iam-disabled: true`
- Python 3.12-arm64 required for gcloud interactive auth on Windows machine
- Bundled gcloud Python works for non-interactive commands
- GitHub: clone from `sshirey-cpc/confluence-point-webpage` using SSH
- **Do NOT touch** `lmrf-website` service or `balmy-limiter-491013-a8` project during CPC work

---

## 9. Security Notes

- `service-account-key.json` exists in `contact-function/` — it is gitignored but physically on disk. Guard this file.
- `.gitignore` blocks: `.env`, `*.key`, `*.pem`, `service-account*.json`, `*-key.json`, `credentials.json`
- nginx security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`

---

## 10. Org Policy Workaround (Reference)

The org policy `constraints/iam.allowedPolicyMemberDomains` restricts IAM members to approved domains. This means:

- Cannot add `allUsers` to Cloud Run, GCS buckets, or any IAM policy
- Cannot make GCS buckets publicly readable
- Public access requires: Cloud Run with `invoker-iam-disabled: true` + `ingress: internal-and-cloud-load-balancing` + external Load Balancer

---

## 11. Git History

| Date | Author | Commit | Message |
|---|---|---|---|
| 2026-02-09 | Scott Shirey | `cd1cbe3` | Initial commit — Confluence Point Consulting website |
| 2026-03-03 | Robert Cheek | `ce9a6a4` | Add project scaffolding and security gitignore patterns |
| 2026-03-16 | Scott Shirey | `e3eac02` | Add site improvements, security hardening, and branded auto-reply |

---

*CPC Deployment Documentation — Updated March 25, 2026*
