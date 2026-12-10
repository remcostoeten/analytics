output "server_public_ip" {
  value = oci_core_instance.server.public_ip
}

output "agent_public_ip" {
  value = oci_core_instance.agent.public_ip
}

output "kubeconfig_command" {
  value = "ssh ubuntu@${oci_core_instance.server.public_ip} sudo cat /etc/rancher/k3s/k3s.yaml > ~/.kube/spoar-lab.yaml"
}

output "tunnel_command" {
  value = "ssh -N -L 6443:127.0.0.1:6443 ubuntu@${oci_core_instance.server.public_ip}"
}
