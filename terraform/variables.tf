variable "aws_region" {
  description = "AWS region for every resource in this configuration."
  type        = string
  default     = "eu-central-1"
}

variable "project_name" {
  description = "Short name used in resource names and tags."
  type        = string
  default     = "task-it-up"

  validation {
    condition     = can(regex("^[a-z0-9-]+$", var.project_name))
    error_message = "project_name must contain only lowercase letters, numbers, and hyphens."
  }
}

variable "instance_type" {
  description = "EC2 instance type. t2.nano is the smallest type in eu-central-1."
  type        = string
  default     = "t2.nano"
}

variable "availability_zone" {
  description = "Availability zone for the public subnet. Must belong to aws_region."
  type        = string
  default     = "eu-central-1a"

  validation {
    condition     = startswith(var.availability_zone, var.aws_region)
    error_message = "availability_zone must start with aws_region, for example eu-central-1a."
  }
}

variable "vpc_cidr" {
  description = "CIDR block for the VPC."
  type        = string
  default     = "10.0.0.0/16"

  validation {
    condition     = can(cidrnetmask(var.vpc_cidr))
    error_message = "vpc_cidr must be a valid CIDR block."
  }
}

variable "public_subnet_cidr" {
  description = "CIDR block for the public subnet. Must fit inside vpc_cidr."
  type        = string
  default     = "10.0.1.0/24"

  validation {
    condition     = can(cidrnetmask(var.public_subnet_cidr))
    error_message = "public_subnet_cidr must be a valid CIDR block."
  }
}

variable "allowed_http_cidr" {
  description = "CIDR allowed to open the application on port 80."
  type        = string
  default     = "0.0.0.0/0"

  validation {
    condition     = can(cidrnetmask(var.allowed_http_cidr))
    error_message = "allowed_http_cidr must be a valid CIDR block."
  }
}

variable "enable_ssh" {
  description = "Open port 22. Leave false and use Systems Manager Session Manager."
  type        = bool
  default     = false
}

variable "allowed_ssh_cidr" {
  description = "CIDR allowed to SSH when enable_ssh is true. Prefer your own public IP, for example 203.0.113.4/32."
  type        = string
  default     = "127.0.0.1/32"

  validation {
    condition     = can(cidrnetmask(var.allowed_ssh_cidr))
    error_message = "allowed_ssh_cidr must be a valid CIDR block."
  }
}

variable "key_name" {
  description = "Optional EC2 key pair name. Leave null when using Session Manager."
  type        = string
  default     = null
}

variable "root_volume_size" {
  description = "Root EBS volume size in GiB. Docker images need more than the AMI minimum."
  type        = number
  default     = 30

  validation {
    condition     = var.root_volume_size >= 8 && var.root_volume_size <= 100
    error_message = "root_volume_size must be between 8 and 100 GiB."
  }
}

variable "github_repository" {
  description = "GitHub repository as owner/name. Leave empty to skip the deploy role. Set it and apply before GitHub Actions can deploy."
  type        = string
  default     = ""

  validation {
    condition     = var.github_repository == "" || can(regex("^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$", var.github_repository))
    error_message = "github_repository must look like owner/name."
  }
}

variable "github_oidc_provider_arn" {
  description = "Existing GitHub OIDC provider ARN. Leave empty and Terraform creates the provider when github_repository is set."
  type        = string
  default     = ""
}

variable "ami_ssm_parameter" {
  description = "Public SSM parameter that stores the Amazon Linux 2023 AMI ID. Use the arm64 parameter for Graviton types such as t4g.micro."
  type        = string
  default     = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64"
}
