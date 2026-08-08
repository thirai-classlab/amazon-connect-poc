# TODO(backend): PoC のためローカル state を使用中。
# チーム運用・本番移行時は S3 backend へ移行する(移行手順: backend ブロック追加 → terraform init -migrate-state)。
#   backend "s3" {
#     bucket       = "<state-bucket>"
#     key          = "amazon-connect-poc/terraform.tfstate"
#     region       = "ap-northeast-1"
#     encrypt      = true
#     use_lockfile = true # Terraform 1.10+(それ未満は dynamodb_table を使用)
#   }
terraform {
  required_version = ">= 1.5.7"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.7"
    }
  }
}
