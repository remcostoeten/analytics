variable "oci_profile" {
  type        = string
  description = "Profile in ~/.oci/config that holds the API key"
  default     = "DEFAULT"
}

variable "region" {
  type        = string
  description = "OCI home region, such as eu-amsterdam-1"
}

variable "compartment_ocid" {
  type        = string
  description = "Compartment for every resource; the tenancy OCID uses the root compartment"
}

variable "availability_domain_index" {
  type        = number
  description = "Which availability domain to use; try another one when A1 capacity is out"
  default     = 0
}

variable "ssh_public_key" {
  type        = string
  description = "Public key allowed to SSH in as the ubuntu user"
}

variable "admin_cidr" {
  type        = string
  description = "Address range allowed to reach SSH, such as your own IP with /32"
}

variable "k3s_version" {
  type        = string
  description = "k3s release installed on both nodes"
  default     = "v1.37.3+k3s1"
}
