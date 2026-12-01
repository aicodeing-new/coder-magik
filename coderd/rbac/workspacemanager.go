package rbac

import (
	"context"

	"github.com/google/uuid"
	"github.com/open-policy-agent/opa/v1/rego"
	"golang.org/x/xerrors"

	"github.com/coder/coder/v2/coderd/rbac/policy"
)

// WithWorkspaceManager restricts workspace management by users to managerID.
// The manager still needs the usual permissions. A nil UUID disables the policy.
func WithWorkspaceManager(auth Authorizer, managerID uuid.UUID) Authorizer {
	if managerID == uuid.Nil {
		return auth
	}
	return workspaceManagerAuthorizer{Authorizer: auth, managerID: managerID.String()}
}

type workspaceManagerAuthorizer struct {
	Authorizer
	managerID string
}

func (a workspaceManagerAuthorizer) restricted(subject Subject, action policy.Action, resource string) bool {
	if subject.ID == a.managerID || (subject.Type != SubjectTypeUser && subject.Type != "") {
		return false
	}
	switch resource {
	case ResourceWorkspace.Type, ResourceWorkspaceDormant.Type, ResourcePrebuiltWorkspace.Type,
		ResourceWorkspaceBuildOrchestration.Type:
		return action != policy.ActionRead && action != policy.ActionSSH && action != policy.ActionApplicationConnect
	default:
		return false
	}
}

func (a workspaceManagerAuthorizer) Authorize(ctx context.Context, subject Subject, action policy.Action, object Object) error {
	if a.restricted(subject, action, object.Type) {
		return ForbiddenWithInternal(xerrors.New("workspace management is restricted to the platform"), subject, action, object, nil)
	}
	return a.Authorizer.Authorize(ctx, subject, action, object)
}

func (a workspaceManagerAuthorizer) Prepare(ctx context.Context, subject Subject, action policy.Action, objectType string) (PreparedAuthorized, error) {
	if a.restricted(subject, action, objectType) {
		// An empty query set denies every object, including SQL-filtered rows.
		return &PartialAuthorizer{
			partialQueries:      &rego.PartialQueries{},
			subjectInput:        subject,
			subjectAction:       action,
			subjectResourceType: Object{Type: objectType},
		}, nil
	}
	return a.Authorizer.Prepare(ctx, subject, action, objectType)
}
