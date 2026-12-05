import { inject, injectable } from 'inversify';
import { lazy } from 'react';
import type { PresentationRouteObject, RouteFactory } from '../../../../application/shared/ports/routing.port';
import { DashboardWorkspaceFacade } from '../../../../application/workspace/dashboard/facades/dashboard-workspace.facade';
import { OrganizationManagementFacade } from '../../../../application/workspace/organizations/facades/organization-management.facade';
import { ProtectedRoute } from '../../../shared/routing/protected-route';

const OrganizationScreen = lazy(() =>
  import('../screens/management/organization-screen').then((module) => ({ default: module.OrganizationScreen })),
);

@injectable()
export class OrganizationRoutesFactory implements RouteFactory {
  constructor(
    @inject(DashboardWorkspaceFacade)
    private readonly dashboardWorkspaceFacade: DashboardWorkspaceFacade,
    @inject(OrganizationManagementFacade)
    private readonly organizationManagementFacade: OrganizationManagementFacade,
  ) {}

  create(): PresentationRouteObject[] {
    return [
      {
        path: 'workspace/organizations',
        element: (
          <ProtectedRoute>
            <OrganizationScreen
              dashboardWorkspace={this.dashboardWorkspaceFacade}
              createOrganization={(command) => this.organizationManagementFacade.createOrganization(command)}
              updateOrganization={(command) => this.organizationManagementFacade.updateOrganization(command)}
              listOrganizationMembers={(query) => this.organizationManagementFacade.listOrganizationMembers(query)}
              addOrganizationMember={(command) => this.organizationManagementFacade.addOrganizationMember(command)}
              removeOrganizationMember={(member) =>
                this.organizationManagementFacade.removeOrganizationMember({ memberId: member.id })
              }
              updateOrganizationMemberRole={(command) =>
                this.organizationManagementFacade.updateOrganizationMemberRole(command)
              }
              createProject={(command) => this.organizationManagementFacade.createProject(command)}
              updateProject={(command) => this.organizationManagementFacade.updateProject(command)}
              deleteProject={(command) => this.organizationManagementFacade.deleteProject(command)}
            />
          </ProtectedRoute>
        ),
      },
    ];
  }
}
