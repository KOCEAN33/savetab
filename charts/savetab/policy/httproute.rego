# A parentRef with no sectionName attaches the route to every listener of the Gateway, the
# clear-text one included, so http:// answers with the app instead of the Gateway's redirect.
package main

import rego.v1

deny contains msg if {
	input.kind == "HTTPRoute"
	some ref in input.spec.parentRefs
	object.get(ref, "sectionName", "") != "https"
	msg := sprintf("HTTPRoute %s: parentRef %s must set sectionName https", [input.metadata.name, ref.name])
}
