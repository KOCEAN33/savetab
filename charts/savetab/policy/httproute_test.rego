package main

import rego.v1

route(parent_refs) := {"kind": "HTTPRoute", "metadata": {"name": "savetab"}, "spec": {"parentRefs": parent_refs}}

https_ref := {"name": "homelab", "namespace": "gateway", "sectionName": "https"}

test_route_on_https_passes if {
	count(deny) == 0 with input as route([https_ref])
}

test_route_without_section_name_fails if {
	count(deny) > 0 with input as route([https_ref, {"name": "homelab", "namespace": "gateway"}])
}

test_route_on_http_fails if {
	count(deny) > 0 with input as route([object.union(https_ref, {"sectionName": "http"})])
}
