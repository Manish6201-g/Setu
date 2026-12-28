# Hosting SHASTHRA COMMAND on AWS Free Tier ($0/month)

The PDF's Section 17 lists the full enterprise AWS stack (ECS Fargate, ElastiCache Redis, WAF, RDS PostgreSQL, Secrets Manager). Running all of those together costs **$80–$150/month**.

Because this implementation of **SHASTHRA COMMAND** is built as a **zero-dependency Node.js modular monolith** with built-in **ACID SQLite (WAL mode)** and **<40 MB RAM footprint**, you can host the entire live website (frontend + backend + database + real-time SSE + HTTPS) on **AWS Free Tier for $0/month**!

---

## Option 1 (Recommended — 100% Free, 10 Minutes): Single EC2 `t2.micro` / `t3.micro` + Caddy HTTPS

### What stays Free:
| AWS Service | Free Tier Allowance | Usage |
|---|---|---|
| EC2 `t2.micro` or `t3.micro` (Ubuntu 24.04) | 750 hrs/month (12 mo / AWS Free Plan credits) | 1 always-on server (`ap-south-1` Mumbai) |
| EBS `gp3` volume (20 GB) | 30 GB/month Free | OS + app + SQLite DB |
| S3 Bucket (private) | 5 GB Free | Automated nightly DB backups |
| Caddy + Let's Encrypt | Always Free | Automatic TLS/HTTPS renewal |
| AWS Budgets Alert | Free | Set a **$1 alarm** so you never get surprised |

### Step-by-Step Deployment

1. **Launch EC2 in `ap-south-1` (Mumbai)** (closest to CGC University Mohali — low latency!):
   - AMI: **Ubuntu Server 24.04 LTS**
   - Instance type: **`t3.micro`** (or `t2.micro`, Free Tier eligible)
   - Storage: **20 GB gp3**
   - Security Group inbound rules:
     - `22` (SSH) — restrict to **My IP**
     - `80` (HTTP) — `0.0.0.0/0` (for Let's Encrypt certificate verification)
     - `443` (HTTPS) — `0.0.0.0/0`
     - *(Do NOT open port 8080 publicly! Caddy proxies HTTPS -> localhost:8080.)*
   - Optional: Paste [`ec2-user-data.sh`](./ec2-user-data.sh) into **Advanced Details → User data** to auto-install Node.js, Caddy, and create directories.

2. **Upload or clone your repo onto the EC2 server:**
   ```bash
   ssh -i your-key.pem ubuntu@<EC2_PUBLIC_IP>
   git clone <YOUR_REPO_URL> /opt/shasthra-command
   cd /opt/shasthra-command
   ```

3. **Create production `.env`:**
   ```bash
   cp .env.example .env
   nano .env
   ```
   Set:
   ```env
   NODE_ENV=production
   PORT=8080
   HOST=127.0.0.1
   SESSION_SECRET=<paste output of: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
   DB_PATH=/opt/shasthra-command/data/shasthra.sqlite
   COOKIE_SECURE=true
   SEED_ON_EMPTY=true   # Change to false before real event data import
   ```

4. **Enable systemd auto-start service:**
   ```bash
   sudo cp infrastructure/aws-free/shasthra-api.service /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now shasthra-api
   sudo systemctl status shasthra-api
   ```

5. **Configure Caddy HTTPS (replace `shasthra.yourdomain.com` with your domain or `<ip>.sslip.io`):**
   ```bash
   sudo cp infrastructure/aws-free/Caddyfile /etc/caddy/Caddyfile
   sudo nano /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   ```
   > **No custom domain yet?** Use `<YOUR_EC2_IP>.sslip.io` (e.g., `13.232.10.20.sslip.io`) in the `Caddyfile` — Caddy automatically issues a valid free HTTPS certificate for it!

6. **Schedule daily SQLite backup (local + optional S3):**
   ```bash
   crontab -e
   ```
   Add:
   ```cron
   0 3 * * * sqlite3 /opt/shasthra-command/data/shasthra.sqlite ".backup '/opt/shasthra-command/data/backup-$(date +\%F).sqlite'"
   ```

---

## Option 2: Split Static Hosting on AWS S3 + CloudFront (or AWS Amplify)

If you want global CDN caching for the frontend while keeping the API on EC2 `t3.micro`:
```bash
API_BASE=https://api.yourdomain.com npm run build:web
# Upload dist/web/ to AWS S3 (or connect GitHub repo to AWS Amplify Hosting)
```
On the API `.env`, set `CORS_ORIGIN=https://yourdomain.com` and `COOKIE_SECURE=true`.

---

## Option 3: One-Click CloudFormation Template

Deploy [`cloudformation-free.yaml`](./cloudformation-free.yaml) in **AWS CloudFormation → Create Stack** (`ap-south-1`). It provisions the Free Tier EC2 instance, Security Group (ports 22/80/443), and private S3 backup bucket automatically.

---

## Security & Free Tier Cost Checklist

- [ ] Set an **AWS Billing Budget Alarm** at **$1.00 USD**
- [ ] Replace `SESSION_SECRET` with a fresh 64-char random hex string
- [ ] Replace sample passwords and set `SEED_ON_EMPTY=false` before importing real participant records
- [ ] Keep **RDS PostgreSQL** off until you need managed failover; [`database/prisma/schema.prisma`](../../database/prisma/schema.prisma) is ready when you upgrade
- [ ] Note: AWS Elastic IP is only free while attached to a running instance (avoid leaving unused Elastic IPs).
- [ ] Note: Free Tier eligibility depends on your AWS account age/plan (new AWS accounts receive Free Tier credits + Always Free allowances — verify current pricing in AWS Console before event day).
