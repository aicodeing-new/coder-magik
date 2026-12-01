package rbac_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/stretchr/testify/require"

	"github.com/coder/coder/v2/coderd/rbac"
	"github.com/coder/coder/v2/coderd/rbac/policy"
)

func TestWorkspaceManager(t *testing.T) {
	t.Parallel()

	ctx := t.Context()
	base := rbac.NewAuthorizer(prometheus.NewRegistry())
	require.Same(t, base, rbac.WithWorkspaceManager(base, uuid.Nil))
	managerID := uuid.New()
	auth := rbac.WithWorkspaceManager(base, managerID)
	orgID, ownerID := uuid.New(), uuid.New()
	user := rbac.Subject{
		Type:  rbac.SubjectTypeUser,
		ID:    ownerID.String(),
		Roles: rbac.RoleIdentifiers{rbac.RoleMember(), rbac.ScopedRoleOrgWorkspaceAccess(orgID)},
		Scope: rbac.ScopeAll,
	}
	workspace := rbac.ResourceWorkspace.InOrg(orgID).WithOwner(user.ID).WithID(uuid.New())
	for _, resource := range []rbac.Object{workspace, rbac.ResourceWorkspaceDormant.WithOwner(user.ID).InOrg(orgID)} {
		for _, action := range []policy.Action{
			policy.ActionCreate, policy.ActionUpdate, policy.ActionDelete, policy.ActionShare,
			policy.ActionWorkspaceStart, policy.ActionWorkspaceStop,
			policy.ActionCreateAgent, policy.ActionUpdateAgent, policy.ActionDeleteAgent,
		} {
			require.True(t, rbac.IsUnauthorizedError(auth.Authorize(ctx, user, action, resource)), "%s %s", action, resource.Type)
			prepared, err := auth.Prepare(ctx, user, action, resource.Type)
			require.NoError(t, err)
			require.True(t, rbac.IsUnauthorizedError(prepared.Authorize(ctx, resource)))
			filter, err := prepared.CompileToSQL(ctx, rbac.ConfigWorkspaces())
			require.NoError(t, err)
			require.Equal(t, "false", filter)
		}
	}

	for _, action := range []policy.Action{policy.ActionRead, policy.ActionSSH, policy.ActionApplicationConnect} {
		require.NoError(t, auth.Authorize(ctx, user, action, workspace))
	}
	require.NoError(t, auth.Authorize(ctx, user, policy.ActionCreate, rbac.ResourceApiKey.WithOwner(user.ID)))

	// A grant on someone else's workspace is also subject to the restriction.
	shared := workspace.WithOwner(uuid.NewString()).WithACLUserList(map[string][]policy.Action{
		user.ID: {policy.ActionUpdate, policy.ActionSSH},
	})
	require.NoError(t, base.Authorize(ctx, user, policy.ActionUpdate, shared))
	require.True(t, rbac.IsUnauthorizedError(auth.Authorize(ctx, user, policy.ActionUpdate, shared)))
	require.NoError(t, auth.Authorize(ctx, user, policy.ActionSSH, shared))
	require.True(t, rbac.IsUnauthorizedError(auth.Authorize(ctx, user, policy.ActionSSH, workspace.WithOwner(uuid.NewString()))))

	owner := user
	owner.Roles = rbac.RoleIdentifiers{rbac.RoleOwner(), rbac.RoleMember()}
	require.True(t, rbac.IsUnauthorizedError(auth.Authorize(ctx, owner, policy.ActionDelete, workspace)))
	owner.ID = managerID.String()
	require.NoError(t, auth.Authorize(ctx, owner, policy.ActionDelete, workspace))
	owner.Scope = rbac.ScopeApplicationConnect
	require.True(t, rbac.IsUnauthorizedError(auth.Authorize(ctx, owner, policy.ActionDelete, workspace)))

	agent := user
	agent.Type = rbac.SubjectTypeWorkspaceAgent
	agent.Scope = rbac.WorkspaceAgentScope(rbac.WorkspaceAgentScopeParams{
		OwnerID: ownerID, WorkspaceID: uuid.MustParse(workspace.ID), TemplateID: uuid.New(), VersionID: uuid.New(),
	})
	require.NoError(t, auth.Authorize(ctx, agent, policy.ActionUpdate, workspace))
	require.True(t, rbac.IsUnauthorizedError(auth.Authorize(ctx, agent, policy.ActionUpdate, workspace.WithID(uuid.New()))))
}
