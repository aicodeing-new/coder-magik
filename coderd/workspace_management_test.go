package coderd_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"

	"github.com/coder/coder/v2/agent/agenttest"
	"github.com/coder/coder/v2/coderd/coderdtest"
	"github.com/coder/coder/v2/coderd/database"
	"github.com/coder/coder/v2/coderd/database/dbgen"
	"github.com/coder/coder/v2/coderd/util/ptr"
	"github.com/coder/coder/v2/codersdk"
	"github.com/coder/coder/v2/codersdk/workspacesdk"
	"github.com/coder/coder/v2/provisioner/echo"
	"github.com/coder/coder/v2/provisionersdk/proto"
	"github.com/coder/coder/v2/testutil"
	"github.com/coder/serpent"
)

func TestPlatformManagedWorkspace(t *testing.T) {
	t.Parallel()
	ctx := testutil.Context(t, testutil.WaitLong)
	managerID := uuid.New()
	admin, db := coderdtest.NewWithDatabase(t, &coderdtest.Options{
		IncludeProvisionerDaemon: true,
		DeploymentValues: coderdtest.DeploymentValues(t, func(v *codersdk.DeploymentValues) {
			v.WorkspaceManagerID = serpent.String(managerID.String())
		}),
	})
	first := coderdtest.CreateFirstUser(t, admin)
	member, user := coderdtest.CreateAnotherUser(t, admin, first.OrganizationID)
	dbgen.User(t, db, database.User{ID: managerID, RBACRoles: []string{codersdk.RoleOwner}, Status: database.UserStatusActive})
	dbgen.OrganizationMember(t, db, database.OrganizationMember{UserID: managerID, OrganizationID: first.OrganizationID})
	_, platformToken := dbgen.APIKey(t, db, database.APIKey{UserID: managerID, LoginType: database.LoginTypeToken})
	platform := codersdk.New(admin.URL)
	platform.SetSessionToken(platformToken)

	// Exercise the session key path used by /cli-auth and then authenticate
	// all developer operations with the token issued by the same server.
	key, err := member.CreateAPIKey(ctx, codersdk.Me)
	require.NoError(t, err)
	member.SetSessionToken(key.Key)
	me, err := member.User(ctx, codersdk.Me)
	require.NoError(t, err)
	require.True(t, me.WorkspaceManagementRestricted)
	manager, err := platform.User(ctx, codersdk.Me)
	require.NoError(t, err)
	require.False(t, manager.WorkspaceManagementRestricted)

	requireDenied := func(err error) {
		t.Helper()
		var apiErr *codersdk.Error
		require.ErrorAs(t, err, &apiErr)
		require.Contains(t, []int{http.StatusForbidden, http.StatusNotFound}, apiErr.StatusCode(), "%v", err)
	}
	_, err = admin.CreateToken(ctx, managerID.String(), codersdk.CreateTokenRequest{TokenName: "cross-account"})
	requireDenied(err)

	agentToken := uuid.NewString()
	version := coderdtest.CreateTemplateVersion(t, platform, first.OrganizationID, &echo.Responses{
		Parse: echo.ParseComplete,
		ProvisionGraph: echo.ProvisionGraphWithAgent(agentToken, func(graph *proto.GraphComplete) {
			graph.Parameters = []*proto.RichParameter{
				{Name: "dev_image", Type: "string", DefaultValue: "image:v1", Mutable: true, FormType: proto.ParameterFormType_INPUT},
			}
		}),
	})
	coderdtest.AwaitTemplateVersionJobCompleted(t, platform, version.ID)
	template := coderdtest.CreateTemplate(t, platform, first.OrganizationID, version.ID, func(req *codersdk.CreateTemplateRequest) {
		req.AllowWorkspaceRenames = ptr.Ref(true)
	})
	create := codersdk.CreateWorkspaceRequest{Name: "inference", TemplateID: template.ID}
	_, err = member.CreateUserWorkspace(ctx, codersdk.Me, create)
	requireDenied(err)
	_, err = admin.CreateUserWorkspace(ctx, user.ID.String(), create)
	requireDenied(err)
	ws, err := platform.CreateUserWorkspace(ctx, user.ID.String(), create)
	require.NoError(t, err)
	require.Equal(t, user.ID, ws.OwnerID)
	require.Equal(t, managerID, ws.LatestBuild.InitiatorID)
	coderdtest.AwaitWorkspaceBuildJobCompleted(t, platform, ws.LatestBuild.ID)

	list, err := member.Workspaces(ctx, codersdk.WorkspaceFilter{FilterQuery: "owner:me"})
	require.NoError(t, err)
	require.Len(t, list.Workspaces, 1)
	require.Equal(t, ws.ID, list.Workspaces[0].ID)
	verifyManagedWorkspaceSSH(t, member, ws.ID, agentToken)

	rename := codersdk.UpdateWorkspaceRequest{Name: "renamed"}
	requireDenied(member.UpdateWorkspace(ctx, ws.ID, rename))
	require.NoError(t, platform.UpdateWorkspace(ctx, ws.ID, rename))
	for _, transition := range []codersdk.WorkspaceTransition{
		codersdk.WorkspaceTransitionStop, codersdk.WorkspaceTransitionStart, codersdk.WorkspaceTransitionDelete,
	} {
		request := codersdk.CreateWorkspaceBuildRequest{Transition: transition}
		if transition == codersdk.WorkspaceTransitionStart {
			request.RichParameterValues = []codersdk.WorkspaceBuildParameter{{Name: "dev_image", Value: "image:v2"}}
		}
		_, err = member.CreateWorkspaceBuild(ctx, ws.ID, request)
		requireDenied(err)
		build, err := platform.CreateWorkspaceBuild(ctx, ws.ID, request)
		require.NoError(t, err)
		require.Equal(t, managerID, build.InitiatorID)
		coderdtest.AwaitWorkspaceBuildJobCompleted(t, platform, build.ID)
		if transition == codersdk.WorkspaceTransitionStart {
			params, err := member.WorkspaceBuildParameters(ctx, build.ID)
			require.NoError(t, err)
			require.Equal(t, request.RichParameterValues, params)
		}
	}
	list, err = member.Workspaces(ctx, codersdk.WorkspaceFilter{FilterQuery: "owner:me"})
	require.NoError(t, err)
	require.Empty(t, list.Workspaces)
}

func verifyManagedWorkspaceSSH(t *testing.T, member *codersdk.Client, workspaceID uuid.UUID, agentToken string) {
	t.Helper()
	ctx := testutil.Context(t, testutil.WaitLong)
	agt := agenttest.New(t, member.URL, agentToken)
	defer agt.Close()
	resources := coderdtest.AwaitWorkspaceAgents(t, member, workspaceID)
	conn, err := workspacesdk.New(member).DialAgent(ctx, resources[0].Agents[0].ID, &workspacesdk.DialAgentOptions{Logger: testutil.Logger(t)})
	require.NoError(t, err)
	defer conn.Close()
	client, err := conn.SSHClient(ctx)
	require.NoError(t, err)
	defer client.Close()
	session, err := client.NewSession()
	require.NoError(t, err)
	defer session.Close()
	out, err := session.Output("echo managed-workspace")
	require.NoError(t, err)
	require.Equal(t, "managed-workspace", strings.TrimSpace(string(out)))
}
