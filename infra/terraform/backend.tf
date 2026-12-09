# Estado no R2 (bucket privado zerocast-tfstate) pelo backend S3 compatível.
# O endpoint (que contém o account id do Cloudflare) vem de backend.hcl, fora do git:
#   terraform init -backend-config=backend.hcl
# Credenciais do R2: AWS_ACCESS_KEY_ID e AWS_SECRET_ACCESS_KEY na sessão do terminal.
terraform {
  backend "s3" {
    bucket = "zerocast-tfstate"
    key    = "fase-2/terraform.tfstate"
    region = "auto"

    skip_credentials_validation = true
    skip_region_validation      = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    skip_s3_checksum            = true
    use_path_style              = true

    # Lock por arquivo (escrita condicional). Se o R2 recusar, remover e anotar no guia.
    use_lockfile = true
  }
}
