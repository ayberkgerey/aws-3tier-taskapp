output "ec2_public_ip" {
  description = "Public IPv4 address of the EC2 instance. Copy to EC2_PUBLIC_IP."
  value       = aws_instance.app.public_ip
}

output "ec2_private_ip" {
  description = "Private IPv4 address inside the VPC. Copy to EC2_PRIVATE_IP."
  value       = aws_instance.app.private_ip
}

output "ec2_instance_id" {
  description = "EC2 instance ID. Copy to EC2_INSTANCE_ID. Also used by Session Manager."
  value       = aws_instance.app.id
}

output "application_url" {
  description = "Application URL after the containers are running. Port 80 is empty until the first deploy."
  value       = "http://${aws_instance.app.public_ip}"
}

output "github_deploy_role_arn" {
  description = "Put this in the GitHub variable AWS_ROLE_ARN. Null until github_repository is set and applied."
  value       = try(aws_iam_role.github_deploy[0].arn, null)
}

output "aws_region" {
  description = "Region where these resources were created. Copy to AWS_REGION."
  value       = var.aws_region
}

output "availability_zone" {
  description = "Availability zone of the public subnet. Copy to EC2_AVAILABILITY_ZONE."
  value       = aws_subnet.public.availability_zone
}

output "instance_type" {
  description = "EC2 instance type. Copy to EC2_INSTANCE_TYPE."
  value       = aws_instance.app.instance_type
}

output "vpc_id" {
  description = "VPC ID. Copy to VPC_ID."
  value       = aws_vpc.main.id
}

output "subnet_id" {
  description = "Public subnet ID. Copy to SUBNET_ID."
  value       = aws_subnet.public.id
}

output "security_group_id" {
  description = "Security group ID. Copy to SECURITY_GROUP_ID."
  value       = aws_security_group.app.id
}
