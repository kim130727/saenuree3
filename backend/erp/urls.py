from django.urls import path

from . import views

app_name = "erp"

urlpatterns = [
    path("budgets/", views.api_budgets, name="api_budgets"),
    path("budget-imports/", views.api_budget_imports, name="api_budget_imports"),
    path("budget-imports/<int:batch_id>/", views.api_budget_import_detail, name="api_budget_import_detail"),
    path("budget-imports/<int:batch_id>/resolve/", views.api_budget_import_resolve, name="api_budget_import_resolve"),
    path("budget-versions/<int:version_id>/approve/", views.api_budget_version_approve, name="api_budget_version_approve"),
    path("expenses/", views.api_expenses, name="api_expenses"),
    path("expenses/<int:expense_id>/submit/", views.api_expense_submit, name="api_expense_submit"),
    path("expenses/<int:expense_id>/payments/", views.api_expense_payments, name="api_expense_payments"),
    path("reports/budget-execution/", views.api_budget_execution_report, name="api_budget_execution_report"),
    path("recurring/", views.api_recurring_expenses, name="api_recurring_expenses"),
    path("recurring/<int:schedule_id>/generate/", views.api_recurring_generate, name="api_recurring_generate"),
    path("donations/", views.api_donations, name="api_donations"),
    path("funds/", views.api_funds, name="api_funds"),
    path("accounts/", views.api_accounts, name="api_accounts"),
    path("journal-entries/", views.api_journal_entries, name="api_journal_entries"),
    path("journal-entries/<int:entry_id>/reverse/", views.api_journal_entry_reverse, name="api_journal_entry_reverse"),
    path("bank-reconciliations/", views.api_bank_reconciliations, name="api_bank_reconciliations"),
]
