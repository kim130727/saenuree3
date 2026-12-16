from django.contrib import admin

from .models import (
    AttendanceRecord,
    AttendanceSession,
    ChurchGroup,
    EducationHistory,
    GroupMembership,
    Household,
    HouseholdMembership,
    Member,
    MemberDepartment,
    MemberImportBatch,
    MemberImportRow,
    MemberRelationship,
    MembershipHistory,
    NewcomerTrack,
    PastoralCare,
    VolunteerHistory,
)

admin.site.register(Member)
admin.site.register(Household)
admin.site.register(HouseholdMembership)
admin.site.register(MemberRelationship)
admin.site.register(MembershipHistory)
admin.site.register(ChurchGroup)
admin.site.register(GroupMembership)
admin.site.register(MemberDepartment)
admin.site.register(MemberImportBatch)
admin.site.register(MemberImportRow)
admin.site.register(NewcomerTrack)
admin.site.register(AttendanceSession)
admin.site.register(AttendanceRecord)
admin.site.register(PastoralCare)
admin.site.register(EducationHistory)
admin.site.register(VolunteerHistory)
