from django.conf import settings
from django.urls import path

from . import views

urlpatterns = [
    path("session/", views.SessionView.as_view()),
    path("jobs/", views.JobListCreateView.as_view()),
    path("jobs/bulk/delete/", views.BulkDeleteView.as_view()),
    path("jobs/bulk/transition/", views.BulkTransitionView.as_view()),
    path("jobs/<uuid:pk>/", views.JobDetailView.as_view()),
    path("jobs/<uuid:pk>/conditions/", views.JobConditionAddView.as_view()),
    path("jobs/<uuid:pk>/conditions/remove/", views.JobConditionRemoveView.as_view()),
    path("jobs/<uuid:pk>/history/", views.JobHistoryView.as_view()),
    path("jobs/<uuid:pk>/audit/", views.JobAuditView.as_view()),
    path("jobs/<uuid:pk>/stream/", views.JobStreamView.as_view()),
]

if getattr(settings, "TESTING", False):
    urlpatterns += [
        path("test/reset/", views.TestResetView.as_view()),
    ]
