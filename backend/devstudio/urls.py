from django.urls import path

from . import views

urlpatterns = [
    path("tasks/", views.tasks),
    path("tasks/<int:pk>/", views.edit),
    path("tasks/<int:pk>/claim/", views.claim),
    path("runs/<int:pk>/<str:action>/", views.transition),
]
