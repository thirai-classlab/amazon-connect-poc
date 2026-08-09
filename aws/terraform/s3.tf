# AI ナレッジ用 KB バケット(Faq__c 同期先)

resource "aws_s3_bucket" "kb" {
  bucket        = local.kb_bucket_name
  force_destroy = var.kb_bucket_force_destroy
}

resource "aws_s3_bucket_versioning" "kb" {
  bucket = aws_s3_bucket.kb.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "kb" {
  bucket = aws_s3_bucket.kb.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "kb" {
  bucket = aws_s3_bucket.kb.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# バージョニング有効のため、旧バージョンの無限蓄積を防ぐ
resource "aws_s3_bucket_lifecycle_configuration" "kb" {
  bucket = aws_s3_bucket.kb.id

  rule {
    id     = "expire-noncurrent-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}

# ------------------------------------------------------------
# チャット添付ファイル用バケット(instance storage config ATTACHMENTS の保存先)
#
# 公式仕様(Enable attachments / AssociateInstanceStorageConfig):
#   - StorageType は S3。EncryptionConfig は API 上任意(バケット側 SSE で暗号化)
#   - バージョニング無効だとオブジェクトが完全削除されるため有効化を推奨(公式 Warning)
#   - ブラウザからの添付アップロード/ダウンロードは S3 の署名付き URL 直アクセスのため
#     CORS(PUT/GET)必須。PoC は AllowedOrigins ["*"](公式ドキュメントの Option 2)。
#     本番では Widget 設置ドメインに絞ること
#   - ステージング領域(検証前の一時置き場)は保持 1 日のライフサイクルを推奨(公式)。
#     プレフィックスは Connect が「保存先プレフィックス + staging」で自動生成する
# ------------------------------------------------------------

resource "aws_s3_bucket" "attachments" {
  bucket = local.attachments_bucket_name
}

resource "aws_s3_bucket_versioning" "attachments" {
  bucket = aws_s3_bucket.attachments.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_public_access_block" "attachments" {
  bucket = aws_s3_bucket.attachments.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "attachments" {
  bucket = aws_s3_bucket.attachments.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

# 添付のアップロード(PUT)/ダウンロード(GET)は署名付き URL でブラウザから直接行うため CORS 必須
resource "aws_s3_bucket_cors_configuration" "attachments" {
  bucket = aws_s3_bucket.attachments.id

  cors_rule {
    allowed_methods = ["PUT", "GET"]
    allowed_origins = ["*"]
    allowed_headers = ["*"]
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "attachments" {
  bucket = aws_s3_bucket.attachments.id

  # ステージング領域(検証前の一時置き場)は 1 日で破棄(公式推奨)。
  # 実キーは <prefix>/Staging/chat/YYYY/MM/DD/...(大文字 S。実弾アップロードで確認済み)
  rule {
    id     = "expire-staging-1day"
    status = "Enabled"

    filter {
      prefix = "${local.attachments_prefix}/Staging/"
    }

    expiration {
      days = 1
    }

    noncurrent_version_expiration {
      noncurrent_days = 1
    }
  }

  # バージョニング有効のため、旧バージョンの無限蓄積を防ぐ
  rule {
    id     = "expire-noncurrent-versions"
    status = "Enabled"

    filter {}

    noncurrent_version_expiration {
      noncurrent_days = 30
    }
  }
}
