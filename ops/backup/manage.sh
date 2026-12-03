#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."

profile="${WISHLIST_BACKUP_AWS_PROFILE:-wishlist-backup}"
aws_cli=aws
region=eu-north-1
stack=wishlist-backup
image=wishlist-backup:local
repository=wishlist-backup
secret=wishlist/backup/source
database_host=ep-raspy-cake-b25lbvh6.c-6.eu-central-1.aws.neon.tech
blob_store=store_vaZCtfVncd5aHNjS

fail() { printf '%s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'HELP'
Run from the Wishlist app directory:
  bash ops/backup/manage.sh login
  bash ops/backup/manage.sh key "ENCRYPTED_DIRECTORY"
  bash ops/backup/manage.sh role
  bash ops/backup/manage.sh deploy FINGERPRINT ALERT_EMAIL
  bash ops/backup/manage.sh test [TASK_ARN]
  bash ops/backup/manage.sh status
  bash ops/backup/manage.sh verify
  bash ops/backup/manage.sh enable
  bash ops/backup/manage.sh pause
HELP
}

cloud() { "$aws_cli" --profile "$profile" --region "$region" --no-cli-pager "$@"; }

configure_cloud_cli() {
  local cli_directory="$PWD/.local/operations/aws-backup-cli"
  if [[ "$profile" == wishlist-backup &&
        -x "$cli_directory/bin/aws" && -r "$cli_directory/aws-config" ]]; then
    aws_cli="$cli_directory/bin/aws"
    export AWS_CONFIG_FILE="$cli_directory/aws-config"
    export AWS_SHARED_CREDENTIALS_FILE="$cli_directory/aws-credentials"
    export AWS_LOGIN_CACHE_DIRECTORY="$cli_directory/login-cache"
  fi
}

stack_value() {
  local section="$1" key="$2" value
  value="$(cloud cloudformation describe-stacks --stack-name "$stack" \
    --query "Stacks[0].${section}s[?${section}Key=='$key'].${section}Value | [0]" --output text)"
  [[ -n "$value" && "$value" != None ]] || fail "No $section named $key in the $stack stack."
  printf '%s\n' "$value"
}

build_image() {
  docker build --platform linux/arm64 --provenance=false \
    -f ops/backup/Dockerfile -t "$image" .
  docker run --rm --network none "$image" --self-test
}

new_key() {
  local destination="$1" label fingerprint
  [[ -d "$destination" && -w "$destination" ]] || fail "Choose an existing, writable encrypted directory."
  GPG_TTY="$(tty)"
  export GPG_TTY
  label="Wishlist production backup $(date -u +%Y%m%dT%H%M%SZ)"
  gpg --quick-generate-key "$label" ed25519 cert 2y
  fingerprint="$(gpg --with-colons --list-keys "$label" |
    awk -F: '$1=="fpr" && !found {print $10; found=1}')"
  [[ "$fingerprint" =~ ^[A-F0-9]{40}$ ]] || fail "Could not identify the new key."
  gpg --quick-add-key "$fingerprint" cv25519 encr 2y
  local keyfile="$destination/wishlist-backup-$fingerprint.asc"
  (set -o noclobber; gpg --armor --export-secret-keys "$fingerprint" > "$keyfile")
  [[ -s "$keyfile" ]] || fail "The exported recovery key is empty."
  printf '\nFingerprint: %s\nRecovery key saved to: %s\n' "$fingerprint" "$keyfile"
}

create_role() {
  local password repeated_password
  [[ -t 0 ]] || fail "Open Terminal to enter the new database password."
  read -r -s -p "New wishlist_backup password: " password
  printf '\n' >&2
  read -r -s -p "Repeat the password: " repeated_password
  printf '\n' >&2
  [[ "$password" =~ ^[a-zA-Z0-9]+$ && "$password" == "$repeated_password" ]] ||
    fail "Enter the same password of letters and digits both times."
  printf '%s\n' "$password" | node ops/backup/create-neon-role.mjs
}

deploy() {
  local fingerprint="$1" email="$2" public_key secret_arn registry tag digest result
  [[ "$fingerprint" =~ ^[A-F0-9]{40}$ ]] || fail "Use the full 40-character fingerprint printed by the key command."
  [[ "$email" =~ ^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$ ]] || fail "Enter the email address that should receive alerts."
  public_key="$(gpg --armor --export "$fingerprint" | base64 | tr -d '\n')"
  [[ -n "$public_key" ]] || fail "The public key is missing from your GPG keyring."
  secret_arn="$(cloud secretsmanager describe-secret --secret-id "$secret" --query ARN --output text)"
  [[ "$secret_arn" == "arn:aws:secretsmanager:$region:$account:secret:$secret-"* ]] ||
    fail "The source secret must be in the selected AWS account and Stockholm."

  build_image
  if ! result="$(cloud ecr describe-repositories --repository-names "$repository" 2>&1)"; then
    [[ "$result" == *RepositoryNotFoundException* ]] || fail "$result"
    cloud ecr create-repository --repository-name "$repository" \
      --image-tag-mutability IMMUTABLE >/dev/null
  fi
  registry="$account.dkr.ecr.$region.amazonaws.com"
  tag="v1-$(date -u +%Y%m%dT%H%M%SZ)-$$"
  cloud ecr get-login-password | docker login --username AWS --password-stdin "$registry"
  docker tag "$image" "$registry/$repository:$tag"
  docker push "$registry/$repository:$tag"
  digest="$(cloud ecr describe-images --repository-name "$repository" \
    --image-ids "imageTag=$tag" --query 'imageDetails[0].imageDigest' --output text)"
  [[ "$digest" =~ ^sha256:[a-f0-9]{64}$ ]] || fail "ECR did not return an image digest."
  cloud cloudformation deploy --template-file ops/backup/aws.yaml \
    --stack-name "$stack" --capabilities CAPABILITY_IAM --no-fail-on-empty-changeset \
    --parameter-overrides \
    "ImageUri=$registry/$repository@$digest" "SourceSecretArn=$secret_arn" \
    "DatabaseHost=$database_host" "DatabaseName=neondb" "BlobStoreId=$blob_store" \
    "AlertEmail=$email" "KeyFingerprint=$fingerprint" "PublicKeyBase64=$public_key" \
    "ScheduleState=DISABLED"
  printf 'Deployed with both schedules disabled. Confirm the AWS subscription email before running the test.\n'
}

latest_receipt() {
  cloud s3api list-objects-v2 --bucket "$1" --expected-bucket-owner "$account" \
    --prefix verified/ --output json |
    node -e '
      const listing = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
      const receipts = (listing.Contents ?? []).filter(({ Key }) => /^verified\/[0-9TZ.a-f-]+\.json$/.test(Key));
      receipts.sort((left, right) => Date.parse(right.LastModified) - Date.parse(left.LastModified));
      const latest = receipts[0];
      if (process.argv[1] !== "status") {
        if (latest) console.log(latest.Key);
      } else if (latest) {
        const format = new Intl.DateTimeFormat("en-GB", {
          timeZone: "Europe/Helsinki", dateStyle: "medium", timeStyle: "short",
        });
        console.log(`Latest verified backup: ${format.format(new Date(latest.LastModified))} (Helsinki time)`);
      } else {
        console.log("No verified backup yet.");
      }
    ' "${2:-key}"
}

verify_receipt() (
  local receipt="$1" bucket="$2" directory archive expected actual
  [[ "$receipt" =~ ^verified/[0-9TZ.a-f-]+\.json$ ]] || fail "No verified backup receipt found."
  archive="archives/${receipt#verified/}"
  archive="${archive%.json}.tar.gpg"
  directory="$(mktemp -d)"
  trap 'rm -rf -- "$directory"' EXIT
  cloud s3api get-object --bucket "$bucket" --expected-bucket-owner "$account" \
    --key "$receipt" "$directory/receipt.json" >/dev/null
  expected="$(node -e '
    const receipt = require(process.argv[1]);
    if (receipt.archiveKey !== process.argv[2] || !/^[a-f0-9]{64}$/.test(receipt.archiveSha256))
      throw new Error("The receipt has an invalid archive key or checksum.");
    console.log(receipt.archiveSha256);
  ' "$directory/receipt.json" "$archive")"
  cloud s3api get-object --bucket "$bucket" --expected-bucket-owner "$account" \
    --key "$archive" "$directory/archive.gpg" >/dev/null
  actual="$(shasum -a 256 "$directory/archive.gpg" | cut -d ' ' -f 1)"
  [[ "$actual" == "$expected" ]] || fail "Archive checksum mismatch."
  if ! docker image inspect "$image" >/dev/null 2>&1; then
    build_image
  fi
  if [[ -t 0 ]]; then
    GPG_TTY="$(tty)"
    export GPG_TTY
  fi
  gpg --decrypt "$directory/archive.gpg" |
    docker run --rm -i --network none "$image" --verify-tar
  printf 'Verified receipt: %s\n' "$receipt"
)

test_backup() (
  local task="${1:-}" cluster log_group log_stream events receipt="" bucket response directory
  cluster="$(stack_value Output Cluster)"
  log_group="$(stack_value Output LogGroup)"
  if [[ -z "$task" ]]; then
    task="$(cloud ecs run-task --cluster "$cluster" \
      --task-definition "$(stack_value Output TaskDefinition)" --launch-type FARGATE \
      --network-configuration "$(stack_value Output Network)" \
      --query 'tasks[0].taskArn' --output text)"
  fi
  [[ "$task" == "arn:aws:ecs:$region:$account:task/"* ]] ||
    fail "ECS did not return a task ARN in the selected account. Check the ECS console."
  printf 'Waiting for %s\n' "$task"
  cloud ecs wait tasks-stopped --cluster "$cluster" --tasks "$task" ||
    fail "Wait interrupted. Run 'bash ops/backup/manage.sh test $task' to resume this test."
  log_stream="backup/backup/${task##*/}"
  if [[ "$(cloud ecs describe-tasks --cluster "$cluster" --tasks "$task" \
    --query 'tasks[0].containers[0].exitCode' --output text)" != 0 ]]; then
    cloud ecs describe-tasks --cluster "$cluster" --tasks "$task" \
      --query 'tasks[0].{stopReason:stoppedReason,exit:containers[0].exitCode,container:containers[0].reason}' --output json
    fail "The task failed. Inspect CloudWatch → $log_group → $log_stream."
  fi
  for _attempt in 1 2 3 4 5; do
    if events="$(cloud logs get-log-events --log-group-name "$log_group" \
      --log-stream-name "$log_stream" --no-paginate --output json)"; then
      receipt="$(node -e '
        const { events } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
        for (const { message } of events) {
          let result;
          try { result = JSON.parse(message); } catch { continue; }
          const match = /^archives\/([0-9TZ.a-f-]+)\.tar\.gpg$/.exec(result?.archiveKey);
          if (result?.ok === true && match) console.log(`verified/${match[1]}.json`);
        }
      ' <<< "$events")"
      [[ -z "$receipt" ]] || break
    fi
    sleep 3
  done
  [[ -n "$receipt" ]] || fail "Waiting for the task receipt. Run 'bash ops/backup/manage.sh test $task' to resume."
  bucket="$(stack_value Output Bucket)"
  verify_receipt "$receipt" "$bucket"

  directory="$(mktemp -d)"
  trap 'rm -rf -- "$directory"' EXIT
  response="$(cloud lambda invoke --function-name "$(stack_value Output Monitor)" \
    --cli-binary-format raw-in-base64-out --payload '{"testAlert":true}' \
    "$directory/response.json" --query FunctionError --output text)"
  [[ "$response" == None ]] || fail "The alert test failed. Check the receipt monitor in Lambda."
  node -e 'if (require(process.argv[1]).test !== true) process.exit(1)' "$directory/response.json"
  printf 'Alert requested. Confirm that the test email arrived before enabling both schedules.\n'
)

show_schedules() {
  local output name
  for output in BackupScheduleName MonitorScheduleName; do
    name="$(stack_value Output "$output")"
    cloud scheduler get-schedule --name "$name" \
      --query '{name:Name,state:State,time:ScheduleExpression,timezone:ScheduleExpressionTimezone}' --output table
  done
}

set_schedules() {
  local state="$1" key
  local parameters=("ParameterKey=ScheduleState,ParameterValue=$state")
  if [[ "$(stack_value Parameter ScheduleState)" != "$state" ]]; then
    for key in ImageUri SourceSecretArn DatabaseHost DatabaseName BlobStoreId AlertEmail KeyFingerprint PublicKeyBase64; do
      parameters+=("ParameterKey=$key,UsePreviousValue=true")
    done
    cloud cloudformation update-stack --stack-name "$stack" --use-previous-template \
      --capabilities CAPABILITY_IAM --parameters "${parameters[@]}" >/dev/null
    cloud cloudformation wait stack-update-complete --stack-name "$stack"
  fi
  show_schedules
}

command_name="${1:-help}"
if [[ $# -gt 0 ]]; then shift; fi
case "$command_name:$#" in
  help:0|--help:0|-h:0) usage; exit 0 ;;
  key:1) new_key "$1"; exit 0 ;;
  role:0) create_role; exit 0 ;;
  login:0|deploy:2|test:0|test:1|verify:0|status:0|enable:0|pause:0) ;;
  *) usage >&2; exit 2 ;;
esac

configure_cloud_cli
if [[ "$command_name" == login ]]; then
  cloud login
  exit 0
fi

if ! account="$(cloud sts get-caller-identity --query Account --output text)" ||
  [[ ! "$account" =~ ^[0-9]{12}$ ]]; then
  printf 'Could not verify AWS access for profile %s.\n' "$profile" >&2
  printf 'To renew an AWS console session, run bash ops/backup/manage.sh login\n' >&2
  if [[ "$aws_cli" == aws ]]; then
    printf 'For IAM Identity Center, run aws sso login --profile %s\n' "$profile" >&2
  fi
  exit 1
fi
printf 'AWS account %s · %s\n' "$account" "$region"
case "$command_name" in
  deploy) deploy "$@" ;;
  test) test_backup "$@" ;;
  verify)
    bucket="$(stack_value Output Bucket)"
    verify_receipt "$(latest_receipt "$bucket")" "$bucket"
    ;;
  status)
    show_schedules
    bucket="$(stack_value Output Bucket)"
    latest_receipt "$bucket" status
    ;;
  enable) set_schedules ENABLED ;;
  pause) set_schedules DISABLED ;;
esac
